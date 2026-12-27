# Motion spread experiment result

Recorded 27 December 2026. The [pre-implementation protocol](motion-spread-protocol.md) remains unchanged. The experimental implementation at local commit `d590c07` stays unmerged as a [rejected experiment](https://github.com/Gokuljawahar/kuleshov/tree/archive/spread-experiment). No tuning or repeat gameplay run followed the failed acceptance check.

| Fixture | Current motion | Spread | Matched even spacing |
| --- | ---: | ---: | ---: |
| NASA spacewalk | 0/6 | 0/6 | 0.11/6 mean |
| Last Crossing | 3/5 | 5/5 | 0.24/5 mean |
| Gameplay | Not measured | Not measured | Not measured |

NASA failed both acceptance conditions. Spread returned some frames from two of the four selected parent shots, but no preview overlapped a locked beat by at least two seconds. Parent-shot coverage is a secondary diagnostic, not a beat hit. Last Crossing retained all five beats. Eight focused search and MCP tests passed on the experimental build. The experiment is not shipping.

## Gameplay checksum change

The gameplay searches executed once, but the post-run checksum guard stopped the harness before it wrote any scores or its even-spacing control. The original quick-index checksum was `eb6ade4358de6a691a3516e8a759f941e334b8c1a3a4e2fe8fdbd9fedc246156`. The surviving file is schema 13 with checksum `b188d2e93231c816d533ccf773d29740c6036da56c8cd3a1db2e7f61ec4cbdad`. The original pre-run file is unavailable for an exact replay.

| Disposable gameplay copy | Schema before / after | SHA-256 before | SHA-256 after |
| --- | --- | --- | --- |
| Older sibling index | 12 / 13 | `2a7a74e23b395f28c23ed6fdc935d4a0a89b1029f24b668a910d2ddc0ed5890e` | `621e7d7e88fb03391bfca8b3e773d90197582f1356012e8857a81688a745608f` |
| Surviving quick index | 13 / 13 | `b188d2e93231c816d533ccf773d29740c6036da56c8cd3a1db2e7f61ec4cbdad` | `b188d2e93231c816d533ccf773d29740c6036da56c8cd3a1db2e7f61ec4cbdad` |

The [index opener](../../src/project/database.ts) opens read-only first. For an older schema it closes that connection, calls the writable migration path on the same file, then reopens read-only. The older copy acquired the four schema-13 tables and stayed byte-stable on a second open. Both original files were unchanged by this check. This reproduces the normal migration mechanism that explains the failed checksum guard. It does not recover the lost gameplay metrics.

Before future measurements, copy the fixture index, including any committed WAL state via a consistent SQLite backup. Open that copy with the target build to apply migrations and close it. Confirm that a second open preserves its schema version and checksum, then record that checksum as the baseline. Run both comparison modes against copies of that migrated snapshot, verify the checksums afterward, and write each run receipt before proceeding to the next fixture. Keep source-file checksums separate from index checksums.
