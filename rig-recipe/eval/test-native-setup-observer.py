import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('check_native_setup', HERE / 'check-native-setup-observer.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


def sample(*rows):
    return ('D 2 synthetic_a01\n' + ''.join(f'{i} {row}\n' for i, row in enumerate(rows))
            + f'Z synthetic_a01 {len(rows)} peer-stop\n')


def analyze(text):
    return checker.analyze(text, f'OK 2 synthetic_a01 {len(text.splitlines()) - 2} peer-stop\n')


class SetupTests(unittest.TestCase):
    def test_saved_synthetic_edges_not_wire_boundary(self):
        fixture = HERE / 'fixtures/native-setup-observer-synthetic.txt'
        got = checker.analyze(fixture.read_text(), fixture.with_name(fixture.name+'.ok').read_text())
        self.assertEqual(got['freezeDurationSeconds'], '6')
        self.assertEqual(got['firstCommand']['engineTime'], '11.5')
        self.assertEqual(got['noticeOrdinals'], [4, 5])
        self.assertEqual(got['equipOrdinals'], [6])
        self.assertEqual(got['neutralCounts'], {1: 2, 2: 1})
        self.assertEqual([x['engineTime'] for x in got['preHeaderNeutrals']], ['10.25', '11.25', '11.25'])

    def test_initially_frozen_has_only_remainder(self):
        got = analyze(sample('0 3 0.01 initial-state 1', '0 6 0.01 freeze-edge 1 0 freeze-end'))
        self.assertIsNone(got['freezeDurationSeconds'])
        self.assertEqual(got['observedRemainderSeconds'], '3')

    def test_initially_live_has_no_duration(self):
        got = analyze(sample('0 3 0.01 initial-state 0', '0 4 0.01 first-command 0 2 0'))
        self.assertIsNone(got['freezeDurationSeconds'])
        self.assertIsNone(got['observedRemainderSeconds'])

    def test_cross_round_onset_not_used(self):
        got = analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 0 0', '1 2 0.01 freeze-edge 0 1 restart',
                                     '2 3 0.01 round 1 0', '2 8 0.01 freeze-edge 1 0 freeze-end', '2 9 0.01 first-command 0 2 0'))
        self.assertIsNone(got['freezeDurationSeconds'])

    def test_missing_end_is_not_fabricated(self):
        got = analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 0 0', '1 2 0.01 freeze-edge 0 1 restart',
                                     '1 3 0.01 first-command 0 2 1'))
        self.assertIsNone(got['freezeDurationSeconds'])

    def test_unseen_phase_transition_rejected(self):
        with self.assertRaisesRegex(ValueError, 'transition'):
            analyze(sample('0 1 0.01 initial-state 0', '0 2 0.01 freeze-edge 1 0 freeze-end'))

    def test_no_change_is_not_edge(self):
        with self.assertRaisesRegex(ValueError, 'transition'):
            analyze(sample('0 1 0.01 initial-state 1', '0 2 0.01 freeze-edge 1 1 restart'))

    def test_neutral_after_first_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'neutral'):
            analyze(sample('0 1 0.01 initial-state 0', '0 2 0.01 first-command 0 2 0', '0 3 0.01 pre-header-neutral 2'))

    def test_unlogged_transition_across_round_marker(self):
        with self.assertRaisesRegex(ValueError, 'unlogged phase transition'):
            analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 1 0',
                           '1 8 0.01 freeze-edge 1 0 freeze-end'))

    def test_reset_and_commence_do_not_measure_ordinary_duration(self):
        for reset, reason in [(1, 'freeze-end'), (0, 'commence')]:
            got = analyze(sample('0 1 0.01 initial-state 0', f'1 2 0.01 round 0 {reset}',
                                 '1 2 0.01 freeze-edge 0 1 restart', f'1 8 0.01 freeze-edge 1 0 {reason}'))
            self.assertIsNone(got['freezeDurationSeconds'])
            self.assertEqual(got['nonordinaryRounds'], [1])

    def test_noop_commence_excludes_otherwise_complete_round(self):
        got = analyze(sample('0 1 0.01 initial-state 0', '1 2 0.01 round 0 0',
                             '1 2 0.01 freeze-edge 0 1 restart', '1 8 0.01 freeze-edge 1 0 freeze-end',
                             '1 9 0.01 nonordinary-phase 0 commence'))
        self.assertIsNone(got['freezeDurationSeconds'])
        self.assertEqual(got['nonordinaryRounds'], [1])

    def test_valid_prefix_and_missing_mismatched_receipt_rejected(self):
        good = sample('0 1 0.01 initial-state 0', '0 2 0.01 first-command 0 2 0')
        ok = 'OK 2 synthetic_a01 2 peer-stop\n'
        with self.assertRaisesRegex(ValueError, 'completion footer'):
            checker.analyze(good.rsplit('Z ', 1)[0], ok)
        for receipt in ('', ok.replace('2 peer-stop', '1 peer-stop'), ok.replace('peer-stop', 'round-complete')):
            with self.assertRaisesRegex(ValueError, 'IO receipt'):
                checker.analyze(good, receipt)

    def test_truncation_and_nonmonotone_order(self):
        good = sample('0 1 0.01 initial-state 0', '0 2 0.01 first-command 0 2 0')
        with self.assertRaisesRegex(ValueError, 'truncated'):
            analyze(good.rstrip())
        with self.assertRaisesRegex(ValueError, 'ordinal'):
            analyze(good.replace('\n1 ', '\n2 '))
        with self.assertRaisesRegex(ValueError, 'clock'):
            analyze(good.replace('1 0 2 ', '1 0 0 '))


if __name__ == '__main__':
    unittest.main(verbosity=2)
