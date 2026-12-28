import sys
import io
import json
import subprocess
import tempfile
from pathlib import Path
import unittest
from mcap.reader import make_reader

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from csv_to_mcap import convert


class ConversionTest(unittest.TestCase):
    def test_large_sdk_snapshot_has_seekable_index(self):
        entry = Path(__file__).resolve().parents[1] / "simulator" / "telemetry_mcap.py"
        samples = [
            {"name": "Go2/" + "x" * 90, "value": i, "unit": "m/s", "t": i / 100}
            for i in range(8192)
        ]
        result = subprocess.run([sys.executable, str(entry)], input=json.dumps(samples).encode(),
                                capture_output=True, check=True)
        self.assertGreater(len(result.stdout), 1024 * 1024)
        reader = make_reader(io.BytesIO(result.stdout))
        messages = [message for _, _, message in reader.iter_messages()]
        self.assertEqual(len(messages), len(samples))
        self.assertEqual(json.loads(messages[-1].data)["value"], samples[-1]["value"])

    def test_exact_timeline_and_retry(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "robot run.csv"
            source.write_text("Timestamp,a\n0.000000001,-2\n3.125000001,4.5\n")
            dest, rows = convert(source)
            self.assertEqual(rows, 2)
            with dest.open("rb") as f:
                messages = [record[2] for record in make_reader(f).iter_messages()]
                self.assertEqual([m.log_time for m in messages], [1, 3125000001])
                self.assertEqual([m.publish_time for m in messages], [1, 3125000001])
            with self.assertRaises(ValueError):
                convert(source)
            before = dest.read_bytes()
            source.write_text("Timestamp,a\n1,1\n0,2\n")
            with self.assertRaises(ValueError):
                convert(source, overwrite=True)
            self.assertEqual(dest.read_bytes(), before)

    def test_malformed_timestamp_and_signal(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "bad.csv"
            for row in ["0.0000000001,1", "0,NaN", "-1,2", "NaN,2", "0,1,2"]:
                source.write_text("Timestamp,x\n" + row + "\n")
                with self.assertRaises(ValueError):
                    convert(source)
                self.assertFalse(source.with_suffix(".mcap").exists())


    def test_sdk_snapshot_preserves_invalid_sample(self):
        entry = Path(__file__).resolve().parents[1] / "simulator" / "telemetry_mcap.py"
        samples = [{"name": "error", "value": value, "unit": "rad", "t": t}
                   for t, value in enumerate([1.0, None, 3.0])]
        result = subprocess.run([sys.executable, str(entry)], input=json.dumps(samples).encode(),
                                capture_output=True, check=True)
        records = list(make_reader(io.BytesIO(result.stdout)).iter_messages())
        self.assertEqual([json.loads(message.data)["value"] for _, _, message in records],
                         [1.0, None, 3.0])
        self.assertEqual(json.loads(records[0][0].data)["properties"]["value"]["type"],
                         ["number", "null"])
