import json
import math
import unittest
import mujoco
from mirror import build_mjcf, apply_sample

def chain(n):
    links = [{"id":"base","parent":"world","translation":{"z":100}}]
    joints = []
    for i in range(n):
        parent = "base" if i == 0 else f"link{i-1}"
        joints.append({"id":f"j{i}","parent":parent,"type":"revolute","axis":{"z":1}})
        links.append({"id":f"link{i}","parent":f"j{i}","translation":{"x":100}})
    return {"links":links,"joints":joints}

class MirrorTests(unittest.TestCase):
    def test_five_and_six_joint_models(self):
        for n in (5,6):
            xml, order = build_mjcf(json.dumps(chain(n)))
            model = mujoco.MjModel.from_xml_string(xml)
            data = mujoco.MjData(model)
            apply_sample(mujoco,model,data,order,[0]*n,0)
            self.assertAlmostEqual(data.site("tool_point").xpos[0], n*.1)
            self.assertAlmostEqual(data.site("tool_point").xpos[2], .1)
            apply_sample(mujoco,model,data,order,[90]+[0]*(n-1),1)
            self.assertAlmostEqual(data.site("tool_point").xpos[1],n*.1)
            self.assertAlmostEqual(data.site("tool_point").xpos[0],0)
            self.assertEqual(model.nu,0)
            self.assertEqual(data.time,1)
            before = data.qpos.copy()
            with self.assertRaises(ValueError):
                apply_sample(mujoco,model,data,order,[math.nan]*n,2)
            self.assertTrue((before == data.qpos).all())
            with self.assertRaises(ValueError):
                apply_sample(mujoco,model,data,order,[0]*n,.5)

    def test_bad_chain(self):
        source = chain(5)
        source["links"][1]["parent"] = "world"
        with self.assertRaises(ValueError):
            build_mjcf(json.dumps(source))

    def test_unsupported_joint(self):
        source = chain(5)
        source["joints"][0]["type"] = "prismatic"
        with self.assertRaises(ValueError):
            build_mjcf(json.dumps(source))

    def test_link_orientation(self):
        source = chain(2)
        source["links"][1]["orientation"] = {"type":"ov_degrees","value":{"x":0,"y":0,"z":1,"th":90}}
        xml, order = build_mjcf(json.dumps(source))
        model = mujoco.MjModel.from_xml_string(xml)
        data = mujoco.MjData(model)
        apply_sample(mujoco,model,data,order,[0,0],0)
        self.assertAlmostEqual(data.site("tool_point").xpos[0],.1)
        self.assertAlmostEqual(data.site("tool_point").xpos[1],.1)

if __name__ == "__main__":
    unittest.main()
