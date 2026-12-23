# Compute once, here, what follows from the tensor shapes alone, and store the result in the model.
#
# The export unrolls the overlap-add of its inverse STFT into hundreds of steps on constant indices. ONNX Runtime
# folds them when it builds a session and keeps every intermediate, about 3.3 GB of wasm heap in the browser
# (docs/models.md). Weights are left as they are, so the file grows by 1.7 MB and not by their float32 size.
import sys

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, numpy_helper

# a tensor with more elements than this that is stored in the model is a weight
WEIGHT = 10_000
# the download must not grow by much: what is computed here goes into the file
MAX_ADDED_BYTES = 32 * 2**20


def run(model, feeds, outputs=None):
    """The model's outputs on the CPU, with nothing optimised. `outputs` names other values to read instead."""
    if outputs is not None:
        wanted = onnx.ModelProto()
        wanted.CopyFrom(model)
        del wanted.graph.output[:]
        for name in outputs:
            wanted.graph.output.add().name = name
        model = wanted
    options = ort.SessionOptions()
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    options.log_severity_level = 3
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    return session.run(outputs, feeds)


def input_zeros(model):
    stored = {t.name for t in model.graph.initializer}
    feeds = {}
    for value in model.graph.input:
        if value.name in stored:
            continue
        dims = value.type.tensor_type.shape.dim
        if not all(d.HasField("dim_value") for d in dims):
            raise ValueError(f"{value.name}: the input's shape must be static")
        kind = onnx.helper.tensor_dtype_to_np_dtype(value.type.tensor_type.elem_type)
        feeds[value.name] = np.zeros([d.dim_value for d in dims], kind)
    return feeds


def fold_shapes(model):
    """A copy of `model` with every value that depends only on shapes and small constants already computed."""
    graph = model.graph
    feeds = input_zeros(model)
    constant = {t.name for t in graph.initializer}
    weighty = {t.name for t in graph.initializer if np.prod(t.dims) > WEIGHT}
    folded = set()
    for node in graph.node:  # the graph is in topological order
        if any(a.type in (onnx.AttributeProto.GRAPH, onnx.AttributeProto.GRAPHS) for a in node.attribute):
            raise ValueError(f"{node.name}: subgraphs are not handled")
        if node.op_type.startswith("Random"):
            continue
        stored = any(a.type == onnx.AttributeProto.TENSOR and np.prod(a.t.dims) > WEIGHT for a in node.attribute)
        # a shape says nothing of the values: it is constant even for a tensor that is not
        of_shape = node.op_type in ("Shape", "Size")
        if stored or (not of_shape and any(i in weighty for i in node.input)):
            weighty.update(node.output)
        if of_shape or all(i in constant or i == "" for i in node.input):
            constant.update(node.output)
            if not any(o in weighty for o in node.output):
                folded.update(node.output)

    kept = [n for n in graph.node if n.output[0] not in folded]
    # what no kept node and no output reads is dead; going backwards, a dead node frees its own inputs
    read = {o.name for o in graph.output}
    live = []
    for node in reversed(kept):
        if any(o in read for o in node.output):
            live.append(node)
            read.update(node.input)
    live.reverse()

    needed = sorted(read & folded)
    values = run(model, feeds, needed) if needed else []
    added = sum(v.nbytes for v in values)
    if added > MAX_ADDED_BYTES:
        raise ValueError(f"folding would add {added} bytes to the model")

    out = onnx.ModelProto()
    out.CopyFrom(model)
    del out.graph.node[:]
    out.graph.node.extend(live)
    initializers = [t for t in graph.initializer if t.name in read]
    initializers += [numpy_helper.from_array(v, name) for name, v in zip(needed, values)]
    del out.graph.initializer[:]
    out.graph.initializer.extend(initializers)
    del out.graph.value_info[:]
    return out


def check_same(before, after):
    """Raises unless both give the same numbers for the same noise."""
    rng = np.random.default_rng(1)
    feeds = {name: (rng.standard_normal(zero.shape) * 0.3).astype(zero.dtype) for name, zero in input_zeros(before).items()}
    for a, b in zip(run(before, feeds), run(after, feeds)):
        if not np.array_equal(a, b):
            raise ValueError(f"the folded model differs by up to {np.abs(a - b).max()}")


if __name__ == "__main__":
    src, dst = sys.argv[1:3]
    model = onnx.load(src)
    result = fold_shapes(model)
    check_same(model, result)
    onnx.save(result, dst)
    print(dst, "nodes", len(model.graph.node), "->", len(result.graph.node))
