import ChoicePicker from "./ChoicePicker";
import { open } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import type { MediaOptions } from "./backend";
import { videoPresets } from "./desktop/videoPresets";

const codecs: Record<string, string[]> = {
  mp4: ["h264", "hevc", "av1", "mpeg4"], mkv: ["h264", "hevc", "av1", "vp9", "prores", "mpeg4"],
  mov: ["h264", "hevc", "prores", "mpeg4"], webm: ["vp9", "av1"], avi: ["mpeg4", "h264"],
  "3gp": ["h264", "mpeg4"], ts: ["h264", "hevc", "mpeg2"], m2ts: ["h264", "hevc", "mpeg2"],
};

interface Props {
  format: string;
  value: MediaOptions;
  width: string;
  height: string;
  onChange: (value: MediaOptions) => void;
  onSize: (width: string, height: string) => void;
  onPreset: (format: string, width: string, height: string, value: MediaOptions) => void;
  preview: () => void;
  commands: string[][] | null;
  canPreview: boolean;
}

type NumberField = "crf" | "bitrate" | "targetMib" | "audioBitrate" | "audioTrack" | "subtitleTrack" | "sampleRate" | "channels" | "start" | "duration" | "fps" | "speed";

export default function VideoOptions({ format, value, width, height, onChange, onSize, onPreset, preview, commands, canPreview }: Props) {
  const [assetError, setAssetError] = useState("");
  const [crop, setCrop] = useState(value.crop?.join(",") ?? "");
  const numeric = (label: string, key: NumberField, min: number, max: number, step = 1) => (
    <label className="field" key={key}><span>{label}</span>
      <input type="number" inputMode={step === 1 ? "numeric" : "decimal"} min={min} max={max} step={step} value={value[key] ?? ""} onChange={(event) => {
        onChange({ ...value, [key]: event.target.value === "" ? undefined : Number(event.target.value) });
      }} /></label>
  );
  const choose = async (field: "subtitleFile" | "watermark") => {
    try {
      const path = await open({ filters: [{ name: field === "watermark" ? "PNG image" : "Subtitles", extensions: field === "watermark" ? ["png"] : ["srt", "ass", "vtt"] }] });
      if (typeof path === "string") onChange({ ...value, [field]: path });
      setAssetError("");
    } catch (error) {
      setAssetError(String(error));
    }
  };
  return (
    <details className="video-options">
      <summary>Advanced video and audio</summary>
      <div className="video-fields">
        <ChoicePicker label="Preset" value={value.preset ?? ""}
          choices={[{ value: "", label: "Default" }, ...videoPresets.map(({ id, label }) => ({ value: id, label }))]}
          onChange={(id) => {
            const preset = videoPresets.find((item) => item.id === id);
            if (!preset) { onChange({ ...value, preset: undefined }); return; }
            setCrop("");
            onPreset(preset.format, String(preset.width), String(preset.height), { ...preset.media });
          }} />
        {codecs[format] && <ChoicePicker label="Video codec" value={value.codec ?? ""}
          choices={[{ value: "", label: "Default" }, ...codecs[format].map((codec) => ({ label: codec, value: codec }))]}
          onChange={(codec) => onChange({ ...value, codec: codec || undefined })} />}
        <div className="field-row">
          {numeric("CRF", "crf", 0, 51)}{numeric("Video bitrate (kbps)", "bitrate", 32, 250000)}
        </div>
        {numeric("Target file size (MiB, approximate)", "targetMib", 1, 4096)}
        <label className="check-field"><input type="checkbox" checked={value.twoPass ?? false} onChange={(event) => onChange({ ...value, twoPass: event.target.checked })} />Two-pass H.264 or VP9</label>
        <div className="field-row">
          <label className="field"><span>Width</span><input type="number" inputMode="numeric" min="1" max="16384" value={width} onChange={(event) => onSize(event.target.value, height)} /></label>
          <label className="field"><span>Height</span><input type="number" inputMode="numeric" min="1" max="16384" value={height} onChange={(event) => onSize(width, event.target.value)} /></label>
        </div>
        <div className="field-row">
          {numeric("Start (s)", "start", 0, 864000, 0.001)}{numeric("Duration (s)", "duration", 0.001, 864000, 0.001)}
        </div>
        <div className="field-row">{numeric("FPS", "fps", 1, 240)}{numeric("Speed", "speed", 0.5, 2, 0.01)}</div>
        <label className="field"><span>Crop (x,y,width,height)</span><input pattern="[0-9]+,[0-9]+,[0-9]+,[0-9]+" placeholder="0,0,640,360" value={crop} onChange={(event) => {
          const text = event.target.value;
          setCrop(text);
          onChange({ ...value, crop: /^[0-9]+,[0-9]+,[0-9]+,[0-9]+$/.test(text) ? text.split(",").map(Number) as [number, number, number, number] : undefined });
        }} /></label>
        <ChoicePicker label="Rotate" value={String(value.rotate ?? 0)}
          choices={[0, 90, 180, 270].map((rotate) => ({ value: String(rotate), label: `${rotate}°` }))}
          onChange={(rotate) => onChange({ ...value, rotate: Number(rotate) })} />
        <ChoicePicker label="Flip" value={value.flip ?? ""}
          choices={[{ value: "", label: "None" }, { value: "hflip", label: "Horizontal" }, { value: "vflip", label: "Vertical" }]}
          onChange={(flip) => onChange({ ...value, flip: flip || undefined })} />
        <ChoicePicker label="Aspect ratio" value={value.aspect ?? ""}
          choices={[{ value: "", label: "Source" }, ...["16:9", "4:3", "1:1", "9:16"].map((aspect) => ({ value: aspect, label: aspect }))]}
          onChange={(aspect) => onChange({ ...value, aspect: aspect || undefined })} />
        <ChoicePicker label="Pixel format" value={value.pixelFormat ?? ""}
          choices={[{ value: "", label: "Default" }, ...["yuv420p", "yuv420p10le", "yuv422p", "yuv422p10le", "yuv444p"]
            .map((pixel) => ({ value: pixel, label: pixel }))]}
          onChange={(pixelFormat) => onChange({ ...value, pixelFormat: pixelFormat || undefined })} />
        <label className="check-field"><input type="checkbox" checked={value.toneMap ?? false} onChange={(event) => onChange({ ...value, toneMap: event.target.checked })} />HDR to SDR tone map</label>
        <div className="field-row">{numeric("Audio track (zero-based)", "audioTrack", 0, 63)}{numeric("Audio bitrate (kbps)", "audioBitrate", 8, 640)}</div>
        {["srt", "ass", "vtt"].includes(format) && numeric("Subtitle track (zero-based)", "subtitleTrack", 0, 63)}
        <div className="field-row">{numeric("Sample rate (Hz)", "sampleRate", 8000, 192000)}{numeric("Channels", "channels", 1, 8)}</div>
        <label className="check-field"><input type="checkbox" checked={value.normalize ?? false} onChange={(event) => onChange({ ...value, normalize: event.target.checked })} />Normalize audio loudness</label>
        <button type="button" className="button secondary" onClick={() => void choose("watermark")}>{value.watermark ? "Change PNG watermark" : "Add PNG watermark"}</button>
        {value.watermark && <button type="button" className="button secondary" onClick={() => onChange({ ...value, watermark: undefined })}>Remove watermark</button>}
        <button type="button" className="button secondary" onClick={() => void choose("subtitleFile")}>{value.subtitleFile ? "Change subtitle file" : "Add subtitle file"}</button>
        {value.subtitleFile && <>
          <label className="check-field"><input type="checkbox" checked={value.burnSubtitles ?? false} onChange={(event) => onChange({ ...value, burnSubtitles: event.target.checked })} />Burn in subtitles</label>
          <button type="button" className="button secondary" onClick={() => onChange({ ...value, subtitleFile: undefined, burnSubtitles: false })}>Remove subtitle file</button>
        </>}
        {assetError && <p role="alert">{assetError}</p>}
        <button type="button" disabled={!canPreview} className="button secondary" onClick={preview}>Preview FFmpeg arguments</button>
        {commands?.map((args, index) => <pre className="command-preview" key={index}>{JSON.stringify(args, null, 2)}</pre>)}
      </div>
    </details>
  );
}
