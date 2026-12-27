import { basename } from "node:path";
import type { ProjectContext } from "../project/context.js";
import { mltRuntimeSummary } from "../media/mlt-runtime.js";
import type { ToolRegistry } from "../tools/registry.js";
import { emptyInputSchema, type EmptyInput, type Tool } from "../tools/tool.js";
import {
  detectWhisper,
  modelName,
  whisperSummary,
  type WhisperAvailability,
} from "../whisper/detect.js";

const modelUrl =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/" + modelName;
const clone = "git clone https://github.com/ggml-org/whisper.cpp.git";
const configure = "cmake -S whisper.cpp -B whisper.cpp/build";
const build =
  "cmake --build whisper.cpp/build --config Release --target whisper-cli";
const instructions = [
  "Windows (Developer PowerShell for Visual Studio with Desktop development with C++, Git and CMake):",
  clone,
  configure,
  build,
  "$env:KULESHOV_WHISPER_BIN = (Resolve-Path whisper.cpp/build/bin/Release/whisper-cli.exe).Path",
  'New-Item -ItemType Directory -Force "$HOME/.kuleshov/models"',
  `Invoke-WebRequest "${modelUrl}" -OutFile "$HOME/.kuleshov/models/${modelName}"`,
  "macOS (Homebrew):",
  "brew install whisper-cpp",
  "Linux (Debian/Ubuntu):",
  "sudo apt-get update",
  "sudo apt-get install -y build-essential cmake git curl",
  clone,
  configure + " -DCMAKE_BUILD_TYPE=Release",
  build,
  'export KULESHOV_WHISPER_BIN="$PWD/whisper.cpp/build/bin/whisper-cli"',
  "Model download for macOS and Linux:",
  'mkdir -p "$HOME/.kuleshov/models"',
  `curl -fL "${modelUrl}" -o "$HOME/.kuleshov/models/${modelName}"`,
  "Run kuleshov doctor and kuleshov index --resume in the same shell.",
];

type SetupResult = {
  ok: true;
  whisper: WhisperAvailability;
  mlt: string;
  instructions: string[];
};
class SetupTool implements Tool<EmptyInput, SetupResult> {
  readonly name = "setup";
  readonly description = "Check optional MLT and transcription tools";
  readonly inputSchema = emptyInputSchema;
  async run(_input: EmptyInput, context: ProjectContext): Promise<SetupResult> {
    const whisper = detectWhisper(context.root);
    return {
      ok: true,
      whisper,
      mlt: await mltRuntimeSummary(context.execution?.signal),
      instructions:
        !whisper.binary || !whisper.model
          ? instructions
          : basename(whisper.model).endsWith(".en.bin")
            ? [
                `For Tamil and other languages, place the multilingual model ${modelName} in .kuleshov/models, then run Import footage and build index again. Download: ${modelUrl}`,
              ]
            : [],
    };
  }
}

export function registerSetupTool(registry: ToolRegistry): void {
  registry.register(new SetupTool(), {
    text: (result) =>
      [whisperSummary(result.whisper), result.mlt, ...result.instructions].map(
        (text) => ({
          stream: "stdout",
          text,
        }),
      ),
  });
}
