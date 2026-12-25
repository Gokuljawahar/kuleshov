# Production controls and extension boundaries

The studio owns project selection, creative input and local consent. The tool registry supplies the CLI and MCP with one set of input contracts. Tool implementations receive a ProjectContext. The render command uses an injected MediaEngine, and its FFmpeg adapter compiles editorial settings into process arguments. Analysis stages such as transcription wrap their own executables. A coding agent calls these operations through MCP.

Clip finishing is optional in the versioned plan. Its schema describes SDR adjustments, text placement and gain independently of FFmpeg syntax. The same render path applies those controls to proxies and originals. The final look applies to the entire rendered frame, including titles. OTIO and FCPXML carry the cut list and original source references. The export result lists omitted finishing operations.

To add an editing capability, define a validated tool and its backend adapter, then register the tool in the composition root. Tools that return transcripts or keyframe evidence declare `sharesExcerpts`; MCP checks the declaration against project consent. To add a render control, extend the finishing schema and implement its translation in the renderer. Exercise both the preview and master using generated footage, including output pixels, audio levels or timing as appropriate.

## Production readiness

The verified scope is single-track SDR editing with linked audio, straight cuts, local analysis, versioned plans, preview, H.264/AAC delivery and cut-list interchange. Multitrack editing and mixing, motion graphics and compositing, calibrated color management, HDR and broadcast deliverables need additional implementations and acceptance footage. Representative camera codecs, large projects, interactive latency and imports into the target editors need field trials. The reference-image flow supports editorial interpretation by the agent. Its visual matching quality requires director review.
