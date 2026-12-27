# Preregistered motion spread evaluation

Date: 27 December 2026. Stages: Build and Test. Criteria: Working Result and Engineering Craft, and Problem Worth Solving and Originality.

Model: gpt-6.2-sol. Reasoning effort: low. The implementation is a bounded, opt-in retrieval change with no schema or scoring changes. The main risk is false confidence in editorial coverage. The frozen controls, regression tests and three separate fixtures check that risk directly.

## Selection rules

- Opt in for queryless motion moment search. Use current indexed asset versions and honor the existing source, time, tag and minimum-score filters. Never change stored scores or the default motion, ranked-shot or transcript paths.
- Use indexed motion windows clipped to the requested interval and shot boundary, at most eight seconds. Accept any positive clipped duration, including sub-half-second clips, when its measured cue falls within the clipped interval. Include zero-motion rows as coverage candidates. A source with no eligible windows cannot receive results.
- For each eligible source, split its filtered indexed shot extent into exactly N equal time regions, where N is the requested result limit, default 20. Assign each candidate by preview midpoint; a midpoint on a boundary belongs to the later region. Use source paths in binary ascending order and take one result per source per round, skipping exhausted sources, until N results or exhaustion. Source duration does not give a source extra turns.
- If a source has exactly one eligible indexed shot and the request spans more than one eligible source, reserve that source's first result for the indexed preview nearest the midpoint of its clipped shot. This gives each single-take source a representative preview before further motion picks. Break midpoint ties by higher motion, earlier start, earlier end, earlier cue, then lower shot ID. Zero-motion windows may be used for this representative.
- For other picks, take the strongest eligible window from a region not yet represented by that source, before taking further windows from any represented region. Within either pass choose higher peak, earlier preview start, earlier end, earlier cue, then lower shot ID. A representative marks its region used. Require preview midpoint spacing of at least eight seconds within each source. Equality is allowed. Never duplicate a result or fill from an ineligible window. Return results in selection order.

## Evaluation fixed before implementation

Ten requested previews per project. A beat counts once if any preview from the same source overlaps its pre-existing interval by at least two seconds. Parent-shot coverage is reported separately. Gameplay has 21 original point anchors in its story checklist. It has no annotated intervals. Use its original half-open point-in-preview test without making any new annotations or ranges. Run gameplay only once after implementation is final, reporting spread, current motion, and evenly spaced previews regardless of outcome.

- NASA: the backfilled alternate-cuts index with 562 motion windows and the six existing ranges from the nonlinear rehearsal. The archived ranked-shot baseline found 0/6 beats and 0/4 parent shots. Current motion found 0/6.
- Last Crossing: the existing synthetic studio demo index with 450 motion windows and the five existing locked edit ranges. Ranked shots found 5/5 using six returned shots. Current motion found 3/5 using ten windows.
- Gameplay: existing quick gameplay project with 3,186 motion windows, evaluated against the 21 original point anchors. No search run during registration.

Even spacing uses the same count and exact preview lengths per source as the spread result. Let a source extent be [start, end), as already indexed, and let n be its preview count. For shift j = 0 through 99 and within-source preview i = 0 through n-1, place the center at start + floor((end - start) * (200*i + 2*j + 1) / (200*n)) microseconds. Clamp each preview as a whole to the source extent, retaining its exact assigned length. Use lengths in within-source result order. Average the number of distinct anchors found over all 100 shifts. Report min and max as well. Before coding, the nominal ten full eight-second previews (equal source allocation, extra places in path order) averaged 0.21/6 on NASA, range 0 to 1, and 0.24/5 on Last Crossing, range 0 to 4. The final comparison uses the exact returned lengths and counts.

Acceptance is at least 1/6 on NASA and strictly above its matched even-spacing average, and 5/5 on Last Crossing. Gameplay is a holdout report, with no target. Stop if either acceptance target fails. Do not tune by looking at the locked ranges after the run. Do not modify these rules after the experiment.

Frozen index SHA-256 values: NASA dee5732991547d0bbc78f6be1d571fe2ee3498e9b45f22cbe7385866754344c4, Last Crossing c6c24a3a0356e89e83cd1a4f47641ca9d14e7979e81f51267cbd8ef9551c9881, gameplay eb6ade4358de6a691a3516e8a759f941e334b8c1a3a4e2fe8fdbd9fedc246156.
