import { transcribe } from "./transcribe.js";
import { score } from "./score.js";
import { shots } from "./shots.js";
import { keyframes } from "./keyframes.js";
import { audio } from "./audio.js";
import { motion } from "./motion.js";
import { proxy } from "./proxy.js";
import type { Stage } from "./stage.js";

export const stages: Stage[] = [
  proxy,
  shots,
  keyframes,
  audio,
  motion,
  transcribe,
  score,
];
