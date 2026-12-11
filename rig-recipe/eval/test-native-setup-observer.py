import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('check_native_setup', HERE / 'check-native-setup-observer.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


def sample(*rows):
    return 'D 1 synthetic_a01\n' + ''.join(f'{i} {row}\n' for i, row in enumerate(rows))


class SetupTests(unittest.TestCase):
    def test_saved_synthetic_edges_not_wire_boundary(self):
        got = checker.analyze((HERE / 'fixtures/native-setup-observer-synthetic.txt').read_text())
        self.assertEqual(got['freezeDurationSeconds'], '6')
        self.assertEqual(got['firstCommand']['engineTime'], '11.5')
        self.assertEqual(got['noticeOrdinals'], [4, 5])
        self.assertEqual(got['equipOrdinals'], [6])
        self.assertEqual(got['neutralCounts'], {1: 2, 2: 1})
        self.assertEqual([x['engineTime'] for x in got['preHeaderNeutrals']], ['10.25', '11.25', '11.25'])

    def test_initially_frozen_has_only_remainder(self):
        got = checker.analyze(sample('0 3 0.01 initial-state 1', '0 6 0.01 freeze-edge 1 0'))
        self.assertIsNone(got['freezeDurationSeconds'])
        self.assertEqual(got['observedRemainderSeconds'], '3')

    def test_initially_live_has_no_duration(self):
        got = checker.analyze(sample('0 3 0.01 initial-state 0', '0 4 0.01 first-command 0 2 0'))
        self.assertIsNone(got['freezeDurationSeconds'])
        self.assertIsNone(got['observedRemainderSeconds'])

    def test_cross_round_onset_not_used(self):
        got = checker.analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 0', '1 2 0.01 freeze-edge 0 1',
                                     '2 3 0.01 round 1', '2 8 0.01 freeze-edge 1 0', '2 9 0.01 first-command 0 2 0'))
        self.assertIsNone(got['freezeDurationSeconds'])

    def test_missing_end_is_not_fabricated(self):
        got = checker.analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 0', '1 2 0.01 freeze-edge 0 1',
                                     '1 3 0.01 first-command 0 2 1'))
        self.assertIsNone(got['freezeDurationSeconds'])

    def test_unseen_phase_transition_rejected(self):
        with self.assertRaisesRegex(ValueError, 'transition'):
            checker.analyze(sample('0 1 0.01 initial-state 0', '0 2 0.01 freeze-edge 1 0'))

    def test_no_change_is_not_edge(self):
        with self.assertRaisesRegex(ValueError, 'transition'):
            checker.analyze(sample('0 1 0.01 initial-state 1', '0 2 0.01 freeze-edge 1 1'))

    def test_neutral_after_first_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'neutral'):
            checker.analyze(sample('0 1 0.01 initial-state 0', '0 2 0.01 first-command 0 2 0', '0 3 0.01 pre-header-neutral 2'))

    def test_truncation_and_nonmonotone_order(self):
        good = sample('0 1 0.01 initial-state 0', '0 2 0.01 first-command 0 2 0')
        with self.assertRaisesRegex(ValueError, 'truncated'):
            checker.analyze(good.rstrip())
        with self.assertRaisesRegex(ValueError, 'ordinal'):
            checker.analyze(good.replace('\n1 ', '\n2 '))
        with self.assertRaisesRegex(ValueError, 'clock'):
            checker.analyze(good.replace('1 0 2 ', '1 0 0 '))


if __name__ == '__main__':
    unittest.main(verbosity=2)
