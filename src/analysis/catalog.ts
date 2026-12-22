import { shots } from "./shots.js";
import { keyframes } from "./keyframes.js";
import { proxy } from "./proxy.js";
import type { Stage } from "./stage.js";

export const stages: Stage[] = [proxy, shots, keyframes];
