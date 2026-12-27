# First-time tester script

**Goal**. See whether someone new to Kuleshov can install it, make a three-second cut, and play it using public instructions. Allow 20 minutes. Stop and record where you got stuck. Use a disposable folder and a clip you can share or generate.

1. Visit the [public workshop release](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop). Follow its install instructions and the [public setup guide](../../README.md). Record your OS, approximate elapsed time, and anything you needed to look up or get help with.
2. In a new terminal run `kuleshov doctor`. Note which tools passed, what was missing, and whether the suggested fix made sense.
3. In an empty folder, generate a five-second fixture or use your own disposable video. Run the following and open the exported MP4 in your usual player.

   ```text
   ffmpeg -f lavfi -i testsrc2=size=320x180:rate=30 -t 5 -c:v libx264 -pix_fmt yuv420p fixture.mp4
   kuleshov init --privacy local
   kuleshov trim fixture.mp4 --start 1 --end 4 --output renders/first-cut.mp4
   ```

4. Check whether the output plays and is about three seconds long. Note if the original file still plays. Record every confusing prompt, missing prerequisite, error, or workaround, even if you finished.
5. Tell us briefly how you make short cuts today, what you find frustrating, and whether this workflow would help. Share only what you consent to having summarized. Remove account names and machine paths. Do not send original footage or credentials. A failed install is a useful result.

**Report**. OS, time, step reached, exact sanitized error text, workaround, output result, and permission to quote or summarize your observations in public evidence.
