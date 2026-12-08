import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from flask import Flask, jsonify, render_template, request
from flask_cors import CORS

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STATE_FILE = DATA_DIR / "state.json"

app = Flask(__name__, template_folder=str(BASE_DIR / "templates"))
CORS(app, resources={r"/api/*": {"origins": "*"}})

DEFAULT_TOOLS = [
    {"id": "google-flow", "name": "Google Flow", "url": "https://labs.google/fx/tools/flow", "aliases": ["flow", "veo", "google veo"]},
    {"id": "google-flow-music", "name": "Google Flow Music", "url": "https://labs.google/fx/tools/music-fx", "aliases": ["flow music", "musicfx", "music fx", "google music", "lyria"]},
    {"id": "gemini", "name": "Gemini", "url": "https://gemini.google.com/", "aliases": ["google gemini", "bard"]},
    {"id": "chatgpt", "name": "ChatGPT", "url": "https://chatgpt.com/", "aliases": ["chat gpt", "openai", "gpt"]},
    {"id": "capcut", "name": "CapCut", "url": "https://www.capcut.com/editor", "aliases": ["cap cut", "capcut web", "capcut editor"]},
    {"id": "kling-ai", "name": "Kling AI", "url": "https://app.klingai.com/global/", "aliases": ["kling"]},
    {"id": "hailuo-ai", "name": "Hailuo AI", "url": "https://hailuoai.video/", "aliases": ["hailuo", "minimax"]},
    {"id": "pixverse", "name": "PixVerse", "url": "https://app.pixverse.ai/", "aliases": ["pix verse"]},
    {"id": "haiper-ai", "name": "Haiper AI", "url": "https://haiper.ai/", "aliases": ["haiper"]},
    {"id": "suno", "name": "Suno", "url": "https://suno.com/", "aliases": ["suno ai"]},
    {"id": "runway", "name": "Runway", "url": "https://app.runwayml.com/", "aliases": ["runwayml", "gen-3", "gen-4"]},
    {"id": "luma", "name": "Luma Dream Machine", "url": "https://lumalabs.ai/dream-machine", "aliases": ["luma", "dream machine"]},
    {"id": "midjourney", "name": "Midjourney", "url": "https://www.midjourney.com/", "aliases": ["mj"]},
    {"id": "pika", "name": "Pika", "url": "https://pika.art/", "aliases": ["pika art", "pika labs"]},
    {"id": "elevenlabs", "name": "ElevenLabs", "url": "https://elevenlabs.io/", "aliases": ["eleven labs", "11labs", "voiceover"]},
    {"id": "sora", "name": "Sora", "url": "https://sora.com/", "aliases": ["openai sora"]},
    {"id": "udio", "name": "Udio", "url": "https://www.udio.com/", "aliases": ["udio ai"]},
]

DEFAULT_SCENES = [
    {
        "id": "scene-1",
        "timestamp": "00:00 - 00:05",
        "tool": "Google Flow",
        "prompt": "Slow aerial dolly over a rain-slicked neon alley at dusk, wet asphalt reflections, 35mm anamorphic lens, subtle volumetric mist.",
        "status": "pending",
    },
    {
        "id": "scene-2",
        "timestamp": "00:05 - 00:10",
        "tool": "Kling AI",
        "prompt": "Close-up tracking shot of a protagonist stepping out of a vintage coupe under streetlamps, shallow depth of field, cinematic film grain.",
        "status": "pending",
    },
    {
        "id": "scene-3",
        "timestamp": "00:10 - 00:16",
        "tool": "Hailuo AI",
        "prompt": "Wide architectural shot of a minimalist glass studio overlooking misty pine cliffs at sunrise, golden rim light, calm camera pan.",
        "status": "pending",
    },
    {
        "id": "scene-4",
        "timestamp": "00:00 - 00:30",
        "tool": "Suno",
        "prompt": "Atmospheric ambient electronic score, warm analog synth pads, subtle sub-bass pulse, 92 BPM, no vocals, wide stereo field.",
        "status": "pending",
    },
]


def ensure_state_file() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not STATE_FILE.exists():
        initial = {
            "tools": DEFAULT_TOOLS,
            "scenes": DEFAULT_SCENES,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        STATE_FILE.write_text(json.dumps(initial, indent=2), encoding="utf-8")


def load_state() -> dict:
    ensure_state_file()
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        if "tools" not in data:
            data["tools"] = DEFAULT_TOOLS
        else:
            existing_ids = {t.get("id") for t in data["tools"]}
            for default_tool in DEFAULT_TOOLS:
                if default_tool["id"] in ("google-flow-music", "gemini", "chatgpt", "capcut", "pika", "elevenlabs", "sora", "udio") and default_tool["id"] not in existing_ids:
                    data["tools"].append(default_tool)
        if "scenes" not in data:
            data["scenes"] = []
        return data
    except Exception:
        return {
            "tools": DEFAULT_TOOLS,
            "scenes": [],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }


def save_state(state: dict) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    state["updated_at"] = datetime.now(timezone.utc).isoformat()
    STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    return state


def match_tool(tool_name: str, tools: list) -> dict | None:
    def normalize(text: str) -> str:
        return re.sub(r"[^a-z0-9\s]", "", text.lower()).strip()

    cleaned = normalize(tool_name)
    if not cleaned:
        return None
    for t in tools:
        if normalize(t["name"]) == cleaned:
            return t
    for t in tools:
        if any(normalize(a) == cleaned for a in t.get("aliases", [])):
            return t

    best_tool = None
    best_score = 0
    for t in tools:
        candidates = [t["name"], *t.get("aliases", [])]
        for cand in candidates:
            c_norm = normalize(cand)
            if c_norm and (c_norm in cleaned or cleaned in c_norm) and len(c_norm) > best_score:
                best_score = len(c_norm)
                best_tool = t
    return best_tool


def parse_script_lines(raw_text: str) -> list:
    scenes = []
    lines = [line.strip() for line in raw_text.splitlines() if line.strip()]
    ts_pattern = re.compile(
        r"^[\[\(\*\-\d\.\)]*\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–—to]+\s*\d{1,2}:\d{2}(?::\d{2})?)?)\s*[\]\)\:\|\-]*\s*(.+)$",
        re.IGNORECASE,
    )

    for line in lines:
        # Skip markdown table separator lines like |---|---|---|
        if re.match(r"^\|?[\s\-:]+\|[\s\-:|]+$", line):
            continue

        # Pipe-delimited or markdown table row: | 00:00 - 00:05 | Kling AI | Prompt |
        if "|" in line:
            parts = [p.strip() for p in line.strip("|").split("|")]
            parts = [p for p in parts if p]
            if len(parts) >= 3:
                ts, tool, prompt = parts[0], parts[1], " | ".join(parts[2:])
                if ts.lower() in ("timestamp", "time", "scene") and tool.lower() in ("ai tool", "tool", "ai"):
                    continue
                scenes.append({
                    "id": f"scene-{uuid.uuid4().hex[:8]}",
                    "timestamp": ts,
                    "tool": tool,
                    "prompt": prompt,
                    "status": "pending",
                })
                continue

        # Tab-delimited
        if "\t" in line:
            parts = [p.strip() for p in line.split("\t") if p.strip()]
            if len(parts) >= 3:
                scenes.append({
                    "id": f"scene-{uuid.uuid4().hex[:8]}",
                    "timestamp": parts[0],
                    "tool": parts[1],
                    "prompt": " ".join(parts[2:]),
                    "status": "pending",
                })
                continue

        # Flexible timestamp prefix: [00:00 - 00:05] Kling AI: Prompt text
        m = ts_pattern.match(line)
        if m:
            ts = m.group(1).strip()
            rest = m.group(2).strip()
            tool_match = re.match(r"^([^:\-\|]{2,32}?)\s*(?:\:|\-{1,2}|\|)\s*(.+)$", rest)
            if tool_match:
                tool = tool_match.group(1).strip(" []()")
                prompt = tool_match.group(2).strip()
            else:
                tool = "Custom AI"
                prompt = rest
            scenes.append({
                "id": f"scene-{uuid.uuid4().hex[:8]}",
                "timestamp": ts,
                "tool": tool,
                "prompt": prompt,
                "status": "pending",
            })

    return scenes


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/state", methods=["GET"])
def get_state():
    state = load_state()
    tools = state["tools"]
    enriched_scenes = []
    for s in state["scenes"]:
        matched = match_tool(s.get("tool", ""), tools)
        enriched_scenes.append({
            **s,
            "toolUrl": matched["url"] if matched else "",
            "matchedToolName": matched["name"] if matched else s.get("tool", ""),
        })
    return jsonify({
        "scenes": enriched_scenes,
        "tools": tools,
        "updated_at": state.get("updated_at"),
    })


@app.route("/api/scenes/parse", methods=["POST"])
def parse_and_save_scenes():
    payload = request.get_json(silent=True) or {}
    mode = payload.get("mode", "replace")
    raw_text = payload.get("rawText", "")
    explicit_scenes = payload.get("scenes")

    if isinstance(explicit_scenes, list) and explicit_scenes:
        new_scenes = []
        for item in explicit_scenes:
            new_scenes.append({
                "id": item.get("id") or f"scene-{uuid.uuid4().hex[:8]}",
                "timestamp": str(item.get("timestamp", "")).strip(),
                "tool": str(item.get("tool", "")).strip(),
                "prompt": str(item.get("prompt", "")).strip(),
                "status": "done" if item.get("status") == "done" else "pending",
            })
    else:
        new_scenes = parse_script_lines(raw_text)

    if not new_scenes:
        return jsonify({"error": "No valid scenes detected. Use '00:00 - 00:05 | Tool | Prompt' format."}), 400

    state = load_state()
    if mode == "append":
        state["scenes"].extend(new_scenes)
    else:
        state["scenes"] = new_scenes

    save_state(state)
    return get_state()


@app.route("/api/scenes/<scene_id>/toggle", methods=["POST"])
def toggle_scene(scene_id: str):
    state = load_state()
    found = False
    for s in state["scenes"]:
        if s["id"] == scene_id:
            s["status"] = "done" if s.get("status") != "done" else "pending"
            found = True
            break
    if not found:
        return jsonify({"error": "Scene not found"}), 404
    save_state(state)
    return get_state()


@app.route("/api/scenes/<scene_id>", methods=["DELETE"])
def delete_scene(scene_id: str):
    state = load_state()
    state["scenes"] = [s for s in state["scenes"] if s["id"] != scene_id]
    save_state(state)
    return get_state()


@app.route("/api/scenes/clear", methods=["POST"])
def clear_scenes():
    state = load_state()
    state["scenes"] = []
    save_state(state)
    return get_state()


@app.route("/api/tools", methods=["POST"])
def save_tool():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name", "")).strip()
    url = str(payload.get("url", "")).strip()
    aliases = payload.get("aliases", [])
    tool_id = payload.get("id")

    if not name or not url:
        return jsonify({"error": "Tool name and URL are required."}), 400
    if not url.startswith(("http://", "https://")):
        url = "https://" + url

    if isinstance(aliases, str):
        aliases = [a.strip() for a in aliases.split(",") if a.strip()]

    state = load_state()
    if tool_id:
        updated = False
        for t in state["tools"]:
            if t["id"] == tool_id:
                t["name"] = name
                t["url"] = url
                t["aliases"] = aliases
                updated = True
                break
        if not updated:
            state["tools"].append({"id": tool_id, "name": name, "url": url, "aliases": aliases})
    else:
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or uuid.uuid4().hex[:6]
        state["tools"].append({"id": f"{slug}-{uuid.uuid4().hex[:4]}", "name": name, "url": url, "aliases": aliases})

    save_state(state)
    return get_state()


@app.route("/api/tools/<tool_id>", methods=["DELETE"])
def delete_tool(tool_id: str):
    state = load_state()
    state["tools"] = [t for t in state["tools"] if t["id"] != tool_id]
    save_state(state)
    return get_state()


if __name__ == "__main__":
    ensure_state_file()
    print("SceneCue Dashboard running at http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=True)
