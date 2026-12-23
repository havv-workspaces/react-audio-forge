# Rewrite every float64 value in the graph as float32 (WebGPU has no f64; ORT Web has no f64 ConstantOfShape).
import sys
import onnx
from onnx import TensorProto, numpy_helper

def to32(t):
    a = numpy_helper.to_array(t).astype("float32")
    t.CopyFrom(numpy_helper.from_array(a, t.name))

src, dst = sys.argv[1:3]
m = onnx.load(src)
changed = 0
for t in m.graph.initializer:
    if t.data_type == TensorProto.DOUBLE:
        to32(t); changed += 1
for n in m.graph.node:
    for a in n.attribute:
        if a.type == onnx.AttributeProto.TENSOR and a.t.data_type == TensorProto.DOUBLE:
            to32(a.t); changed += 1
        if n.op_type == "Cast" and a.name == "to" and a.i == TensorProto.DOUBLE:
            a.i = TensorProto.FLOAT; changed += 1
del m.graph.value_info[:]
onnx.save(m, dst)
print(dst, "changed", changed)
