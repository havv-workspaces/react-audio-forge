# A tiny graph with the two kinds of constants the real model has: indices that follow from tensor shapes, and weights.
import unittest

import numpy as np
from onnx import TensorProto, helper, numpy_helper

from fold_shapes import fold_shapes, run

N = 20_000  # larger than what counts as a weight


def tiny_model(mix_shape=(1, N)):
    nodes = [
        # shape-only: the length of the input, a range up to it, a buffer of zeros filled by ScatterND
        helper.make_node("Shape", ["mix"], ["shape"]),
        helper.make_node("Gather", ["shape", "one"], ["length"], axis=0),
        helper.make_node("Range", ["zero", "length", "step"], ["index"]),
        helper.make_node("Unsqueeze", ["index", "axes"], ["where"]),
        helper.make_node("Cast", ["index"], ["values"], to=TensorProto.FLOAT),
        helper.make_node("ConstantOfShape", ["count"], ["zeros"]),
        helper.make_node("ScatterND", ["zeros", "where", "values"], ["ramp"]),
        # weight-derived: must stay as the small fp16 tensor and its Cast
        helper.make_node("Cast", ["weight"], ["weight32"], to=TensorProto.FLOAT),
        helper.make_node("Mul", ["mix", "weight32"], ["scaled"]),
        helper.make_node("Add", ["scaled", "ramp"], ["out"]),
    ]
    initializers = [
        numpy_helper.from_array(np.array(0, np.int64), "zero"),
        numpy_helper.from_array(np.array(1, np.int64), "one"),
        numpy_helper.from_array(np.array(1, np.int64), "step"),
        numpy_helper.from_array(np.array([1], np.int64), "axes"),
        numpy_helper.from_array(np.array([N], np.int64), "count"),
        numpy_helper.from_array(np.full(N, 0.5, np.float16), "weight"),
    ]
    graph = helper.make_graph(
        nodes,
        "tiny",
        [helper.make_tensor_value_info("mix", TensorProto.FLOAT, mix_shape)],
        [helper.make_tensor_value_info("out", TensorProto.FLOAT, (1, N))],
        initializers,
    )
    return helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=8)


class FoldShapes(unittest.TestCase):
    def test_computes_what_follows_from_shapes_and_keeps_the_weights(self):
        model = tiny_model()
        folded = fold_shapes(model)
        self.assertEqual([n.op_type for n in folded.graph.node], ["Cast", "Mul", "Add"])
        by_name = {t.name: t for t in folded.graph.initializer}
        self.assertEqual(sorted(by_name), ["ramp", "weight"])
        self.assertEqual(by_name["weight"].data_type, TensorProto.FLOAT16)
        x = np.linspace(-1, 1, N, dtype=np.float32).reshape(1, N)
        np.testing.assert_array_equal(run(folded, {"mix": x}), run(model, {"mix": x}))

    def test_leaves_the_given_model_alone(self):
        model = tiny_model()
        before = model.SerializeToString()
        fold_shapes(model)
        self.assertEqual(model.SerializeToString(), before)

    def test_refuses_an_input_of_unknown_shape(self):
        with self.assertRaisesRegex(ValueError, "static"):
            fold_shapes(tiny_model(mix_shape=("batch", N)))


if __name__ == "__main__":
    unittest.main()
