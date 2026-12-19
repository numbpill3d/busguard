from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
import worker


class Bench(TestCase):
    def test_incident(self):
        result = worker.analyze(Path('logs/sleigh.log').read_bytes(), False)
        self.assertEqual(result['peak'], (120, 2, 1048))
        self.assertEqual(result['faults'], {'P0217': [3], 'P0300': [3]})
        self.assertEqual(result['comments_removed'], 1)
        self.assertNotIn('cansend', worker.brief(result))

    def test_control(self):
        result = worker.analyze(Path('logs/control.csv').read_bytes(), True)
        self.assertEqual(result['peak'][0], 74)
        self.assertEqual(result['faults'], {})
        self.assertEqual(result['responses'], 1)

    def test_invalid_frames(self):
        data = b'1,7E8,0643020217\n2,7E8,1043020217030000\n3,FFF,00\n4,001,A'
        result = worker.analyze(data, True)
        self.assertEqual(result['skipped'], 4)
        self.assertFalse(result['faults'])

    def test_paths(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'logs').mkdir()
            (root/'reports').mkdir()
            source = root/'logs/input.log'
            source.symlink_to(Path('logs/sleigh.log').resolve())
            with self.assertRaises(OSError):
                worker.run('input.log', root)
            for bad in ['../input.log', '/dev/zero', 'a.asc', 'a;curl.log']:
                with self.assertRaises(ValueError):
                    worker.run(bad, root)
            (root/'logs/x.log').write_bytes(b'')
            report = root/'reports/x.log.md'
            report.symlink_to(root/'logs/x.log')
            self.assertEqual(worker.run('x.log', root), report.read_text())
            self.assertEqual((root/'logs/x.log').read_bytes(), b'')
