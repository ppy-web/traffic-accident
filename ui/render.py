"""Render the Critical Distance UI design boards with Pillow."""

from functools import lru_cache
from pathlib import Path
import argparse
import json
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps, ImageStat


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
FONTS = Path(os.getenv("WINDIR", "C:/Windows")) / "Fonts"
SIZES = {"desktop": (1440, 810), "landscape": (844, 390), "portrait": (390, 844)}
BG = "#10191F"
LINE = (241, 248, 255, 56)
WHITE = "#FBFDFF"
MUTED = "#C0CBCF"
YELLOW = "#F5D94E"
RED = "#FF8E78"
GREEN = "#8DDBBB"
DARK = "#12202A"
GLASS = (246, 251, 255)

STATES = [
    ("home", "首页", "Home", "开始", "Start"),
    ("loading", "资源加载", "Loading", "开始", "Start"),
    ("load-error", "初始化失败", "Startup error", "开始", "Start"),
    ("controls", "操作说明", "Controls", "开始", "Start"),
    ("settings", "首页设置 · 默认", "Settings · defaults", "开始", "Start"),
    ("drive", "接管 · 跟车视角", "Takeover · chase camera", "驾驶", "Driving"),
    ("cockpit", "驾驶舱视角", "Cockpit camera", "驾驶", "Driving"),
    ("brake", "险情 A · 前车急刹", "Incident A · sudden braking", "驾驶", "Driving"),
    ("merge", "险情 B · 旁车加塞", "Incident B · vehicle cutting in", "驾驶", "Driving"),
    ("cargo", "险情 C · 货物掉落", "Incident C · falling cargo", "驾驶", "Driving"),
    ("manual-drive", "手动慢动作与辅助提示", "Manual slow motion and guides", "驾驶", "Driving"),
    ("quiet-drive", "关闭慢动作与危险预警", "Slow motion and warnings off", "驾驶", "Driving"),
    ("minor", "轻碰后继续驾驶", "Continue after minor contact", "驾驶", "Driving"),
    ("fallback", "车辆资源降级提示", "Vehicle model fallback notice", "驾驶", "Driving"),
    ("pause", "暂停", "Paused", "驾驶", "Driving"),
    ("pause-settings", "暂停设置 · 手动", "Pause settings · manual", "驾驶", "Driving"),
    ("settings-off", "暂停设置 · 关闭", "Pause settings · off", "驾驶", "Driving"),
    ("highlight", "严重碰撞特写", "Severe collision highlight", "结算与复盘", "Results & review"),
    ("score", "计分结算 · 严重碰撞", "Scored result · severe collision", "结算与复盘", "Results & review"),
    ("total-loss", "计分结算 · 车损 100%", "Scored result · 100% damage", "结算与复盘", "Results & review"),
    ("clean-score", "计分结算 · 无损结束", "Scored result · no damage", "结算与复盘", "Results & review"),
    ("unscored", "首次险情前结束", "Ended before first incident", "结算与复盘", "Results & review"),
    ("timeline", "图文复盘 · 任意险情重试", "Timeline · retry any incident", "结算与复盘", "Results & review"),
    ("replay", "最后一次险情 · 播放中", "Last incident · playing", "结算与复盘", "Results & review"),
    ("replay-paused", "最后一次险情 · 驾驶舱暂停", "Last incident · paused in cockpit", "结算与复盘", "Results & review"),
    ("practice", "重试 · 接管", "Retry · takeover", "结算与复盘", "Results & review"),
    ("comparison", "重试 · 原处置与本次对照", "Retry · comparison", "结算与复盘", "Results & review"),
    ("records", "个人最佳与最近 10 局", "Personal bests and last 10 drives", "本机成绩", "Records"),
    ("records-empty", "本机成绩为空", "Empty records", "本机成绩", "Records"),
    ("records-off", "本机存储不可用", "Local storage unavailable", "本机成绩", "Records"),
]

EVENTS = [
    (("前车急刹", "Sudden braking"), "brake", "00:42", ("轻微碰撞", "Minor contact"), RED,
     (("前车亮起刹车灯", "Brake lights appeared"), ("1.8 秒后开始制动", "Braked after 1.8 s"),
      ("车头接触前车 · 车损 +10%", "Front impact · damage +10%"))),
    (("旁车加塞", "Vehicle cutting in"), "merge", "02:16", ("成功避险", "Avoided"), GREEN,
     (("左侧车辆越过车道线", "Car crossed from the left"), ("0.7 秒后松开油门", "Lifted off after 0.7 s"),
      ("保持间距 · 车损 +0%", "Space maintained · damage +0%"))),
    (("货物掉落", "Falling cargo"), "cargo", "04:31", ("严重碰撞", "Severe collision"), RED,
     (("箱体落入行驶车道", "Box fell into the lane"), ("1.2 秒后开始制动", "Braked after 1.2 s"),
      ("避让时碰撞旁车 · 车损 +20%", "Contact with adjacent car · damage +20%"))),
]


@lru_cache(maxsize=None)
def font(size, weight):
    if weight == "mono":
        return ImageFont.truetype(str(FONTS / "consola.ttf"), size)
    if weight in ("display", "racing-ui"):
        variant = "BoldItalic" if weight == "display" else "SemiBold"
        return ImageFont.truetype(str(ASSETS / "fonts" / f"ChakraPetch-{variant}.ttf"), size)
    result = ImageFont.truetype(str(FONTS / "NotoSansSC-VF.ttf"), size)
    result.set_variation_by_axes([850 if weight == "title" else weight])
    return result


def text_style(text, weight):
    if all(ord(char) < 256 for char in text):
        if weight == "title":
            return "display"
        if isinstance(weight, int) and weight >= 550:
            return "racing-ui"
    return weight


@lru_cache(maxsize=64)
def angled_text(text, size, anchor):
    face = font(size, "title")
    left, top, right, bottom = face.getbbox(text, anchor=anchor)
    height = bottom - top + 4
    pad = round(height * .12) + 2
    mask = Image.new("L", (right - left + 2 * pad, height))
    ImageDraw.Draw(mask).text((pad - left, 2 - top), text, 255, font=face, anchor=anchor)
    mask = mask.transform(mask.size, Image.Transform.AFFINE, (1, .13, -height * .065, 0, 1, 0),
                          Image.Resampling.BICUBIC)
    return mask, (left - pad, top - 2)


@lru_cache(maxsize=None)
def asset(name):
    return Image.open(ASSETS / f"{name}.jpg").convert("RGB")


@lru_cache(maxsize=40)
def fitted(name, width, height, center):
    return ImageOps.fit(asset(name), (width, height), Image.Resampling.LANCZOS, centering=center)


@lru_cache(maxsize=50)
def gradient(w, h, top, bottom, rgb):
    opacity = Image.linear_gradient("L").resize((w, h)).point(
        [round(top + (bottom - top) * i / 255) for i in range(256)]
    )
    fill = Image.new("RGB", (w, h), rgb)
    return fill, opacity


class Artboard:
    def __init__(self, device, language):
        self.device = device
        self.en = language == "en"
        self.w, self.h = SIZES[device]
        self.p = device == "portrait"
        self.l = device == "landscape"
        self.d = device == "desktop"
        self.m = 48 if self.d else 24 if self.l else 20
        self.image = Image.new("RGB", (self.w, self.h), BG)
        self.pen = ImageDraw.Draw(self.image, "RGBA")

    def t(self, zh, en):
        return en if self.en else zh

    def text(self, xy, text, size, color=WHITE, weight=450, anchor="lt"):
        style = text_style(text, weight)
        if style == "title":
            mask, (dx, dy) = angled_text(text, size, anchor)
            self.image.paste(color, (round(xy[0] + dx), round(xy[1] + dy)), mask)
        else:
            self.pen.text(xy, text, font=font(size, style), fill=color, anchor=anchor)

    def measure(self, text, size, weight=450):
        return self.pen.textlength(text, font=font(size, text_style(text, weight)))

    def wrap(self, x, y, text, size, width, color=MUTED, weight=450, step=None):
        tokens = text.split() if self.en else list(text)
        separator = " " if self.en else ""
        rows = [""]
        for token in tokens:
            candidate = separator.join((rows[-1], token)).lstrip()
            if rows[-1] and self.measure(candidate, size, weight) > width:
                rows.append(token)
            else:
                rows[-1] = candidate
        for index, row in enumerate(rows):
            self.text((x, y + index * (step or size + 8)), row, size, color, weight)
        return len(rows)

    def box(self, xy, fill=None, outline=None, radius=0, width=1):
        if fill or outline:
            self.pen.rounded_rectangle(xy, radius, fill, outline, width)

    def glass(self, rect, opacity=35, stroke=94, cut=11, blur=9, sheen=True):
        x, y, r, b = map(round, rect)
        w, h = r - x + 1, b - y + 1
        cut = min(cut, h // 3, w // 3)
        vertices = [(cut, 0), (w - 1, 0), (w - 1, h - 1 - cut),
                    (w - 1 - cut, h - 1), (0, h - 1), (0, cut)]
        mask = Image.new("L", (w, h))
        ImageDraw.Draw(mask).polygon(vertices, fill=255)
        plate = self.image.crop((x, y, r + 1, b + 1))
        if blur:
            plate = plate.filter(ImageFilter.GaussianBlur(blur))
        plate = Image.blend(plate, Image.new("RGB", (w, h), GLASS), opacity / 255)
        self.image.paste(plate, (x, y), mask)
        if stroke:
            edge = [(x + px, y + py) for px, py in vertices]
            self.line(edge + edge[:1], (*GLASS, stroke))
        if sheen and w > 2 * cut + 12:
            self.line([(x + cut, y + 1), (x + cut + min(48, w // 4), y + 1)],
                      (255, 255, 255, min(stroke + 45, 190)))

    def glass_text(self, rect):
        x, y, r, b = map(round, rect)
        w, h = r - x, b - y
        core = self.image.crop((x + w // 4, y + h // 4, r - w // 4, b - h // 4))
        luma = ImageStat.Stat(core.convert("L")).mean[0]
        return DARK if luma > 127 else WHITE

    def line(self, points, fill=LINE, width=1):
        self.pen.line(points, fill=fill, width=width, joint="curve")

    def shade(self, xy, first, last, rgb=(8, 14, 17)):
        x, y, r, b = xy
        fill, mask = gradient(r - x, b - y, first, last, rgb)
        self.image.paste(fill, (x, y), mask)

    def picture(self, name, xy, center=(0.5, 0.5), radius=0):
        x, y, r, b = xy
        w, h = r - x, b - y
        photo = fitted(name, w, h, center)
        mask = None
        if radius:
            mask = Image.new("L", (w, h))
            ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius, 255)
        self.image.paste(photo, (x, y), mask)

    def icon(self, name, cx, cy, color=WHITE, scale=1):
        def coords(points):
            return [(cx + x * scale, cy + y * scale) for x, y in points]

        def stroke(points, width=2):
            self.line(coords(points), color, max(1, round(width * scale)))

        def face(points):
            self.pen.polygon(coords(points), fill=color)

        if name in {"left", "right", "up", "down"}:
            arrows = {"left": [(-8, 0), (5, 0), (-3, -5), (-8, 0), (-3, 5)],
                      "right": [(8, 0), (-5, 0), (3, -5), (8, 0), (3, 5)],
                      "up": [(0, -8), (0, 5), (-5, -3), (0, -8), (5, -3)],
                      "down": [(0, 8), (0, -5), (-5, 3), (0, 8), (5, 3)]}
            tip, tail, a, _, b = arrows[name]
            stroke([tail, tip])
            stroke([a, tip, b])
        elif name == "play":
            face([(-5, -7), (7, 0), (-5, 7)])
        elif name == "pause":
            stroke([(-4, -6), (-4, 6)], 3)
            stroke([(4, -6), (4, 6)], 3)
        elif name == "view":
            stroke([(-8, -5), (3, -5), (3, 5), (-8, 5), (-8, -5)])
            stroke([(3, -2), (8, -5), (8, 5), (3, 2)])
        elif name == "stop":
            face([(-5, -5), (5, -5), (5, 5), (-5, 5)])
        elif name == "warn":
            stroke([(0, -8), (8, 7), (-8, 7), (0, -8)], 1.5)
            stroke([(0, -3), (0, 1)], 1.4)
            stroke([(0, 4), (0, 4)], 1.4)
        elif name == "slow":
            stroke([(2, -8), (-4, 0), (1, 0), (-2, 8), (6, -2), (1, -2)], 1.5)
        elif name == "pedal":
            stroke([(-4, 7), (-4, -7), (4, -7), (4, 7), (-4, 7)], 1.5)
            for dy in (-4, 0, 4):
                stroke([(-1, dy), (1, dy)], 1)
        elif name == "chart":
            stroke([(-7, 7), (8, 7)])
            for dx, high in ((-5, 1), (0, -4), (5, -7)):
                stroke([(dx, 4), (dx, high)], 2)
        elif name == "damage":
            stroke([(-8, 4), (-8, -1), (-5, -5), (5, -5), (8, -1), (8, 4), (-8, 4)])
            stroke([(-6, 4), (-6, 7)])
            stroke([(6, 4), (6, 7)])
            stroke([(-5, 0), (5, 0)], 1)
        elif name == "flag":
            stroke([(-6, 8), (-6, -7), (7, -7), (3, -3), (7, 1), (-6, 1)])
        elif name == "return":
            stroke([(-7, 0), (-1, -6), (7, -6), (7, 5), (-6, 5)])
            stroke([(-7, 0), (-7, -5), (-2, 0), (-7, 0)], 1.5)

    def mark(self, x, y, size=1, centered=False):
        offset = 10 if centered else 0
        for i in (0, 1):
            xx = x + (i * 13 - offset) * size
            self.pen.polygon([(xx, y + 17 * size), (xx + 8 * size, y),
                              (xx + 15 * size, y), (xx + 7 * size, y + 17 * size)], fill=YELLOW)

    def brand(self, x, y, small=False):
        self.mark(x, y + 1, .76 if small else 1)
        dx = 27 if small else 39
        self.text((x + dx, y), "临界车距", 13 if small else 16, WHITE, "title")
        self.text((x + dx, y + (17 if small else 22)), "Critical Distance", 11 if small else 13,
                  MUTED, "display")

    def button(self, x, y, w, h, label, style="secondary", icon=None, size=None):
        bounds = (x, y, x + w, y + h)
        if style == "quiet":
            color = MUTED
        else:
            opacity, stroke, cut = {
                "primary": (224, 200, 12),
                "secondary": (31, 76, 8),
                "glass": (42, 112, 9),
                "danger": (33, 101, 9),
            }[style]
            self.glass(bounds, opacity, stroke, cut)
            color = self.glass_text(bounds)
            if style == "primary":
                self.line([(x + cut, y + h), (x + cut + min(35, w // 4), y + h)], YELLOW, 2)
            elif style == "danger":
                color = RED if color == WHITE else "#872F23"
        size = size or (16 if self.d else 13)
        weight = 750 if style == "primary" else 600
        if label and icon:
            stem = self.measure(label, size, weight) / 2
            self.icon(icon, x + w / 2 - stem - 9, y + h / 2, color, .85)
            self.text((x + w / 2 + 10, y + h / 2), label, size, color, weight, "mm")
        elif label:
            self.text((x + w / 2, y + h / 2), label, size, color, weight, "mm")
        elif icon:
            self.icon(icon, x + w / 2, y + h / 2, color)

    def tag(self, x, y, label, color=YELLOW, size=13):
        w = int(self.measure(label, size, 700)) + 34
        bounds = (x, y, x + w, y + 27)
        self.glass(bounds, 42, 100, 6)
        self.pen.ellipse((x + 10, y + 11, x + 15, y + 16), fill=color)
        self.text((x + 22, y + 13), label, size, self.glass_text(bounds), 700, "lm")
        return w

    def nav(self, back=None):
        h = 69 if self.d else 49 if self.l else 62
        self.brand(self.m, 16 if self.d else 8 if self.l else 13, not self.d)
        if back:
            w = 164 if self.d else 136
            self.button(self.w - self.m - w, (h - 36) // 2, w, 36, back, "glass", "left",
                        14 if self.d else 12)
        self.line([(self.m, h), (self.w - self.m, h)])

    def menu_scene(self, name="expressway"):
        self.picture(name, (0, 0, self.w, self.h), (0.50, 0.52))
        self.shade((0, 0, self.w, self.h), 119, 47)
        self.shade((0, self.h // 2, self.w, self.h), 0, 166)

    def review_scene(self, name="expressway"):
        self.picture(name, (0, 0, self.w, self.h), (.5, .52))
        self.shade((0, 0, self.w, self.h), 184, 220, (10, 19, 25))

    def home(self):
        self.menu_scene()
        x = self.w // 2
        self.button(self.w - self.m - (141 if self.d else 120), self.m, 141 if self.d else 120,
                    40, "简体中文  /  EN", "glass", size=12)
        pivot = 188 if self.d else 69 if self.l else 229
        self.mark(x, pivot, 1.65 if self.d else 1.1, centered=True)
        title = (x, pivot + (43 if self.d else 27))
        title_size = 101 if self.d else 57 if self.l else 62
        self.text((x + 1, title[1] + 3), "临界车距", title_size, "#1D2A32", "title", "mt")
        self.text(title, "临界车距", title_size, WHITE, "title", "mt")
        self.text((x, pivot + (163 if self.d else 101 if self.l else 107)), "CRITICAL DISTANCE",
                  33 if self.d else 21 if self.l else 22, WHITE, "display", "mt")
        self.text((x, pivot + (221 if self.d else 135 if self.l else 147)),
                  self.t("高速公路事故应急处置模拟器", "Expressway incident driving simulator"),
                  19 if self.d else 13, WHITE, 500, "mt")
        w = 294 if self.d else 236
        y = 461 if self.d else 237 if self.l else 422
        self.button(x - w // 2, y, w, 61 if self.d else 50 if self.p else 46,
                    self.t("开始驾驶", "Start driving"), "primary", "play", 20 if self.d else 16)
        y = self.h - (101 if self.d else 65 if self.l else 113)
        labels = (self.t("设置", "Settings"), self.t("操作说明", "Controls"),
                  self.t("本机成绩", "Local records"))
        gap = 8
        w = 137 if self.d else 111
        x = (self.w - (3 * w + 2 * gap)) // 2
        for i, label in enumerate(labels):
            self.button(x + i * (w + gap), y, w, 42, label, "glass")

    def modal(self, title, width=560, height=420, dim=111, in_drive=False):
        if in_drive:
            self.road_frame("expressway")
            self.mirrors()
        else:
            self.menu_scene()
        self.box((0, 0, self.w, self.h), (6, 11, 14, dim))
        if self.p:
            width = self.w - 2 * self.m
        x, y = (self.w - width) // 2, (self.h - height) // 2
        self.brand(self.m, 17 if not self.d else 29, not self.d)
        self.glass((x, y, x + width, y + height), 42, 114, 16, blur=18)
        self.pen.polygon([(x + 15, y + 38), (x + 23, y + 18), (x + 27, y + 18), (x + 19, y + 38)],
                         fill=YELLOW)
        self.text((x + 32, y + 18), title, 29 if self.d else 22, WHITE, "title")
        return x, y, width

    def startup(self, state):
        error = state == "load-error"
        x, y, w = self.modal(self.t("启动失败", "Could not start") if error else
                             self.t("正在准备驾驶", "Preparing to drive"),
                             500 if self.d else 432, 223 if self.d else 195)
        if error:
            self.wrap(x + 24, y + 68, self.t("场景加载失败。请重新加载游戏。", "The scene failed to load. Reload to try again."),
                      16 if self.d else 14, w - 48)
            self.button(x + 24, y + 126, w - 48, 47, self.t("重新加载", "Reload"), "primary", "return")
        else:
            self.text((x + 24, y + 74), self.t("加载车辆与道路", "Loading vehicles and road"), 15, MUTED)
            self.text((x + w - 24, y + 72), "68%", 19, YELLOW, "display", "rt")
            self.box((x + 24, y + 116, x + w - 24, y + 122), LINE, radius=3)
            self.box((x + 24, y + 116, x + 24 + int((w - 48) * .68), y + 122), YELLOW, radius=3)

    def controls(self):
        height = 447 if self.d else 354 if self.l else 548
        x, y, w = self.modal(self.t("操作说明", "Controls"), 620 if self.d else 560, height)
        left = x + 23
        if self.d:
            labels = ((self.t("油门", "Accelerate"), "W  /  ↑"), (self.t("刹车", "Brake"), "S  /  ↓"),
                      (self.t("左转 / 右转", "Steer left / right"), "A / D  ·  ← / →"),
                      (self.t("手动慢动作", "Manual slow motion"), self.t("空格", "SPACE")),
                      (self.t("切换视角", "Switch camera"), "C"), (self.t("暂停", "Pause"), "ESC"))
        else:
            labels = ((self.t("左手转向", "Steer with left hand"), "←   →"),
                      (self.t("右手控制油门与刹车", "Accelerate or brake with right hand"), self.t("按住", "HOLD")),
                      (self.t("手动慢动作", "Manual slow motion"), "slow"),
                      (self.t("切换视角", "Switch camera"), "view"), (self.t("暂停", "Pause"), "pause"))
        start = y + (82 if self.d else 57 if self.l else 82)
        step = 44 if self.d else 38 if self.l else 53
        for i, (label, key) in enumerate(labels):
            yy = start + i * step
            self.text((left, yy + 9), label, 17 if self.d else 13, WHITE, 550)
            bw = 120 if self.d else 91 if self.l else 59
            self.glass((x + w - 23 - bw, yy, x + w - 23, yy + 30), 29, 75, 6, blur=3)
            if key in ("slow", "view", "pause"):
                self.icon(key, x + w - 23 - bw / 2, yy + 15)
            else:
                self.text((x + w - 23 - bw / 2, yy + 15), key, 13, YELLOW,
                          650 if key in ("空格", "按住") else "mono", "mm")
            self.line([(left, yy + step - 4), (x + w - 23, yy + step - 4)])
        note = self.t("可同时转向与加速或刹车。", "You can steer while accelerating or braking.")
        if not self.d:
            self.wrap(left, start + len(labels) * step + 10, note, 13, w - 46)
        self.button(left, y + height - 61, w - 46, 42, self.t("返回首页", "Back to home"), "primary", "left")

    def toggle(self, x, y, on):
        self.box((x, y, x + 44, y + 24), (*GLASS, 106 if on else 39),
                 YELLOW if on else (*GLASS, 84), radius=6)
        offset = 32 if on else 12
        self.box((x + offset - 7, y + 5, x + offset + 7, y + 19), YELLOW if on else WHITE, radius=3)

    def settings(self, state):
        during = state != "settings"
        mode = {"settings": 0, "pause-settings": 1, "settings-off": 2}[state]
        height = 496 if self.d else 354 if self.l else 543
        x, y, w = self.modal(self.t("设置", "Settings"), 640 if self.d else 584, height, in_drive=during)
        left, right = x + 23, x + w - 23
        yy = y + (72 if self.d or self.p else 54)
        if self.p:
            self.text((left, yy), self.t("语言", "Language"), 15, WHITE, 650)
            yy += 26
            language_x = left
            language_width = (right - left - 8) // 2
        else:
            self.text((left, yy + 11), self.t("语言", "Language"), 17 if self.d else 14, WHITE, 650)
            language_width = 119 if self.d else 104
            language_x = right - 2 * language_width - 8
        for i, label in enumerate(("简体中文", "English")):
            self.button(language_x + i * (language_width + 8), yy, language_width, 39 if self.p else 34,
                        label, "primary" if i == self.en else "secondary", size=13)
        yy += 62 if self.d or self.p else 45
        self.text((left, yy), self.t("慢动作", "Slow motion"), 17 if self.d else 15, WHITE, 650)
        yy += 27 if self.d or self.p else 22
        mode_width = (right - left - 12) // 3
        labels = (self.t("自动", "Auto"), self.t("手动", "Manual"), self.t("关闭", "Off"))
        for i, label in enumerate(labels):
            self.button(left + i * (mode_width + 6), yy, mode_width, 37 if not self.l else 29,
                        label, "primary" if mode == i else "secondary", size=13)
        detail = (self.t("发生险情时自动触发。", "Starts automatically when an incident occurs."),
                  self.t("按空格或点按慢动作按钮。", "Use Space or tap the slow-motion button."),
                  self.t("驾驶中以正常速度进行。", "Drive at normal speed."))[mode]
        yy += 46 if not self.l else 34
        self.text((left, yy), detail, 14 if self.d else 12, MUTED)
        yy += 35 if not self.l else 26
        rows = ((self.t("危险预警", "Hazard warnings"), mode != 2),
                (self.t("车距提示", "Following distance"), mode == 1),
                (self.t("车道辅助线", "Lane guides"), mode == 1))
        step = 49 if self.d or self.p else 33
        for i, (label, value) in enumerate(rows):
            sy = yy + i * step
            self.line([(left, sy), (right, sy)])
            self.text((left, sy + step // 2), label, 16 if self.d else 14, WHITE, 550, "lm")
            self.text((right - 53, sy + step // 2), self.t("开", "On") if value else self.t("关", "Off"),
                      12, YELLOW if value else MUTED, 650, "rm")
            self.toggle(right - 44, sy + step // 2 - 12, value)
        self.button(left, y + height - (60 if not self.l else 46), w - 46, 42 if not self.l else 36,
                    self.t("返回暂停", "Back to pause") if during else self.t("返回首页", "Back to home"),
                    "secondary", "left")

    def mirrors(self):
        w, h = (166, 63) if self.d else (111, 43) if self.l else (87, 43)
        center_w = 254 if self.d else 159 if self.l else 149
        top = 28 if self.d else 12 if self.l else 22
        side_y = 214 if self.d else 101 if self.l else 103
        mirrors = (("center", self.w // 2 - center_w // 2, top, center_w),
                   ("left", self.m, side_y, w), ("right", self.w - self.m - w, side_y, w))
        for name, x, y, width in mirrors:
            self.glass((x - 4, y - 4, x + width + 4, y + h + 4), 45, 146, 9, blur=5)
            self.picture(f"mirror-{name}", (x, y, x + width, y + h), (.5, .51), 3)
            self.line([(x + width // 2 - 11, y + h - 3), (x + width // 2 + 11, y + h - 3)],
                      (241, 244, 225, 115))

    def gauge(self, speed, replay=False):
        if replay:
            x, y = ((400, 523) if self.d else (241, 240) if self.l else (131, 492))
        else:
            x, y = ((420, 507) if self.d else (246, 244) if self.l else (120, 526))
        r = 35 if self.d else 23
        self.glass((x - r - 4, y - r + 1, x + r + 4, y + 19), 21, 67, 9, blur=4, sheen=False)
        self.pen.arc((x - r, y - r, x + r, y + r), 205, 333, fill="#34494C", width=2)
        self.pen.arc((x - r, y - r, x + r, y + r), 205, 285, fill=YELLOW, width=2)
        self.text((x, y - 3), str(speed), 28 if self.d else 20, WHITE, "display", "mm")
        self.text((x, y + 13), "km/h", 11 if self.d else 8, MUTED, "mono", "mm")

    def road_frame(self, name, replay=False):
        cockpit = name == "cockpit"
        if self.p:
            y, bottom = (138, 694) if replay else (76, 711)
            if cockpit:
                y, bottom = (176, 626) if replay else (141, 680)
                name = "cockpit-portrait"
            self.picture(name, (0, y, self.w, bottom), (.5, .5))
            self.shade((0, y, self.w, y + 100), 196, 0)
            self.shade((0, bottom - 151, self.w, bottom), 0, 254, (12, 19, 23))
        else:
            self.picture(name, (0, 0, self.w, self.h), (.5, .50 if cockpit else .57))
            if not cockpit or replay:
                self.shade((0, 0, self.w, self.h // 4), 110, 0)
            self.shade((0, int(self.h * .63), self.w, self.h), 0, 146)

    def damage(self, x, y, value):
        w = 124 if self.d else 102
        left = x - w
        bounds = (left - 11, y - 10, x + 11, y + 35)
        self.glass(bounds, 40, 82, 8, blur=7)
        ink = self.glass_text(bounds)
        signal = ("#872F23" if ink == DARK else RED) if value else ink
        self.icon("damage", left + 8, y + 7, signal, .8)
        self.text((left + 23, y + 8), self.t("车损", "Damage"), 14 if self.d else 12, ink, 650, "lm")
        self.text((left + w, y + 6), f"{value}%", 20 if self.d else 15, signal,
                  "display", "rm")
        self.box((left, y + 23, left + w, y + 26), (226, 235, 230, 80), radius=1)
        if value:
            self.box((left, y + 23, left + int(w * value / 100), y + 26), signal, radius=1)

    def speed(self, speed, y):
        x = self.w // 2 - 128 if self.l else self.m
        width = 210 if self.d else 144
        height = 100 if self.d else 62
        bounds = (x, y, x + width, y + height)
        self.glass(bounds, 35, 97, 14 if self.d else 9)
        ink = self.glass_text(bounds)
        self.text((x + (14 if self.d else 11), y + height / 2 - 1), str(speed),
                  79 if self.d else 46, ink, "display", "lm")
        self.text((x + width - (15 if self.d else 11), y + height - (23 if self.d else 16)),
                  "km/h", 18 if self.d else 12, ink, "racing-ui", "rm")
        self.line([(x + 13, y + height), (x + 38, y + height)], YELLOW, 2)

    def drive(self, state):
        configurations = {
            "drive": ("expressway", 80, 0, None), "cockpit": ("cockpit", 92, 0, None),
            "brake": ("brake", 96, 0, "up"), "merge": ("merge", 88, 10, "left"),
            "cargo": ("cargo", 104, 10, "up"), "manual-drive": ("brake", 93, 0, None),
            "quiet-drive": ("merge", 91, 10, None), "minor": ("expressway", 64, 10, None),
            "practice": ("brake", 96, 0, None), "fallback": ("simplified", 80, 0, None),
        }
        scene, speed, damage, hazard = configurations[state]
        cockpit = scene == "cockpit"
        self.road_frame(scene)
        # In the wide cockpit comps the mirror surfaces are part of the 3D shot.
        if not cockpit or self.p:
            self.mirrors()
        head = 29 if self.d else 15 if self.l else 23
        width = 122 if self.d else 104 if self.l else 52
        if self.p:
            self.button(self.m, head, width, 46, "", "glass", "pause")
            self.button(self.w - self.m - width, head, width, 46, "", "glass", "view")
        else:
            self.button(self.m, head, width, 43 if self.d else 38,
                        self.t("暂停", "Pause"), "glass", "pause")
            self.button(self.w - self.m - width, head, width, 43 if self.d else 38,
                        self.t("视角", "Camera"), "glass", "view")
        y = 662 if self.d else 290 if self.l else 604
        if cockpit:
            self.gauge(speed)
        else:
            self.speed(speed, y)
        if self.d:
            self.damage(self.w - self.m - 11, y + 55, damage)
        elif self.l:
            self.damage(self.w // 2 + 152, y + 24, damage)
        else:
            self.damage(self.w - self.m - 11, y + 26, damage)

        if hazard:
            cy = 131 if self.d else 80 if self.l else 111
            cx = self.w // 2
            if self.p and hazard == "left":
                cx -= 40
            elif not self.p and hazard == "left":
                cx -= 201 if self.d else 118
            self.glass((cx - 21, cy - 21, cx + 21, cy + 21), 61, 179, 8, blur=8)
            self.line([(cx - 12, cy + 21), (cx + 9, cy + 21)], YELLOW, 2)
            self.icon(hazard, cx, cy, DARK, 1.55)
            self.icon(hazard, cx, cy, YELLOW, 1.15)
            self.drive_status(self.t("自动慢动作", "Auto slow motion"), "slow",
                              169 if self.d else 65 if self.l else 160,
                              center=self.w // 2 + 118 if self.l else None)
        elif state == "minor":
            self.drive_status(self.t("车头受损 · 车损 +10%", "Front damage · +10%"), "damage",
                              125 if self.d else 71 if self.l else 164, RED)
        elif state == "practice":
            self.drive_status(self.t("险情练习 · 前车急刹", "Practice · sudden braking"), "flag",
                              125 if self.d else 71 if self.l else 164)
        elif state == "fallback":
            self.drive_status(self.t("车辆模型加载失败，已启用简化车辆", "Vehicle model unavailable · using simplified model"),
                              "warn", 125 if self.d else 71 if self.l else 164)
        elif state == "manual-drive":
            self.guides()
            if self.d:
                self.button(self.w // 2 - 115, self.h - 87, 230, 41,
                            self.t("空格  手动慢动作", "SPACE  Slow motion"), "glass", "slow")
        if not self.d:
            self.touch(state == "manual-drive")

    def drive_status(self, label, icon, y, color=YELLOW, center=None):
        size = 15 if self.d else 12
        w = max(128, int(self.measure(label, size, 650)) + 52)
        x = (self.w // 2 if center is None else center) - w // 2
        bounds = (x, y, x + w, y + 32)
        self.glass(bounds, 67, 143, 7)
        ink = self.glass_text(bounds)
        self.icon(icon, x + 18, y + 16, ink, .85)
        self.line([(x + 8, y + 32), (x + 27, y + 32)], color, 2)
        self.text((x + 34, y + 16), label, size, ink, 650, "lm")

    def guides(self):
        x = self.w // 2
        top = 360 if self.d else 175 if self.l else 350
        last = 632 if self.d else 288 if self.l else 567
        spread = 201 if self.d else 117 if self.l else 128
        for sign in (-1, 1):
            self.line([(x + sign * 14, top + 9), (x + sign * spread, last)], (249, 229, 113, 166), 2)
        w = 76 if self.d else 59
        bounds = (x - w // 2, top - 33, x + w // 2, top - 6)
        self.glass(bounds, 122, 150, 5, blur=7)
        self.text((x, top - 19), "18 m", 16 if self.d else 14, self.glass_text(bounds), "display", "mm")

    def touch(self, manual):
        y = 312 if self.l else 737
        h = 55 if self.l else 58
        w = 56 if self.l else 58
        gap = 8
        for i, icon in enumerate(("left", "right")):
            self.button(self.m + i * (w + gap), y, w, h, "", "glass", icon)
        for i, name in enumerate((self.t("刹车", "Brake"), self.t("油门", "Gas"))):
            x = self.w - self.m - (2 - i) * w - (1 - i) * gap
            self.button(x, y, w, h, "", "glass")
            ink = self.glass_text((x, y, x + w, y + h))
            self.icon("pedal", x + w // 2, y + 18, ink)
            if i:
                self.line([(x + 10, y + h), (x + 27, y + h)], YELLOW, 2)
            self.text((x + w // 2, y + 39), name, 11, ink, 650, "mm")
        if manual:
            x = self.m + 2 * (w + gap) + 10 if self.l else self.w // 2 - 24
            self.button(x, y + 7, 48, 45, "", "glass", "slow")

    def pause(self):
        height = 333 if self.d or self.p else 282
        x, y, w = self.modal(self.t("暂停", "Paused"), 474 if self.d else 394, height, in_drive=True)
        left = x + 24
        yy = y + (89 if not self.l else 67)
        for i, (label, icon, style) in enumerate((
            (self.t("继续驾驶", "Resume drive"), "play", "primary"),
            (self.t("设置", "Settings"), None, "secondary"),
            (self.t("结束并结算", "End drive"), "stop", "danger"),
        )):
            self.button(left, yy + (64 if not self.l else 56) * i, w - 48,
                        51 if not self.l else 46, label, style, icon, 17 if self.d else 14)

    def highlight(self):
        self.road_frame("collision")
        self.nav()
        x = self.m
        y = 649 if self.d else 266 if self.l else 638
        self.tag(x, y, self.t("慢镜头特写", "Slow-motion highlight"), RED)
        self.text((x, y + 42), self.t("严重碰撞", "Severe collision"), 49 if self.d else 28,
                  WHITE, "title")
        if self.p:
            self.button(x, 735, self.w - 2 * x, 49, self.t("跳过特写", "Skip highlight"), "glass", "right")
        else:
            self.button(self.w - x - 174, y + 38, 174, 43,
                        self.t("跳过特写", "Skip highlight"), "glass", "right")
        py = self.h - (34 if self.d else 18 if self.l else 31)
        self.box((x, py, self.w - x, py + 3), (221, 226, 225, 88), radius=1)
        self.box((x, py, x + int((self.w - x * 2) * .58), py + 3), YELLOW, radius=1)

    def heading(self, title, helper=None):
        y = 95 if self.d else 62 if self.l else 78
        self.text((self.m, y), title, 42 if self.d else 25 if self.l else 28, WHITE, "title")
        if helper:
            self.text((self.w - self.m, y + (14 if self.d else 6)), helper,
                      15 if self.d else 12, MUTED, 500, "rt")

    def inspect_vehicle(self, state, bounds, damage, distance, safe):
        x, y, r, b = bounds
        self.glass(bounds, 29, 88, 12)
        image = {"score": "vehicle", "total-loss": "wrecked", "clean-score": "clean"}[state]
        inset, footer = 1, 54 if self.d else 43
        self.picture(image, (x + inset, y + inset, r - inset, b - footer), (.5, .48 if state != "score" else .56), 5)
        self.shade((x + 1, y + 1, r - 1, min(b - footer, y + 85)), 167, 0)
        self.text((x + 15, y + 15), self.t("车辆外观", "Vehicle condition"), 16 if self.d else 12,
                  WHITE, 700)
        marker = self.t("外观完好", "Undamaged") if not damage else self.t("前左侧受损", "Front-left damage")
        if damage:
            mx = x + int((r - x) * (.25 if state == "score" else .34))
            my = y + int((b - y - footer) * (.70 if state == "score" else .65))
            self.pen.ellipse((mx - 6, my - 6, mx + 6, my + 6), outline=RED, width=2)
            self.line([(mx - 5, my + 5), (mx - 20, my + 18), (x + 16, my + 18)], RED, 1)
            self.text((x + 16, my + 21), marker, 13 if self.d else 11, WHITE, 650)
        else:
            mw = int(self.measure(marker, 12, 700)) + 34
            self.tag(r - mw - 13, y + 10, marker, GREEN, 12)
        self.line([(x + 1, b - footer), (r - 1, b - footer)])
        stats = ((self.t("车损", "Damage"), f"{damage}%", RED if damage else WHITE),
                 (self.t("里程", "Distance"), f"{distance} km", WHITE),
                 (self.t("成功避险", "Avoided"), str(safe), WHITE))
        for i, (label, value, color) in enumerate(stats):
            left = x + (r - x) * i // 3 + (18 if self.d else 10)
            if i:
                sx = x + (r - x) * i // 3
                self.line([(sx, b - footer + 8), (sx, b - 8)])
            self.text((left, b - footer + 7), label, 13 if self.d else 10, MUTED, 600)
            self.text((left, b - 21 if self.d else b - 11), value, 23 if self.d else 17,
                      color, "display", "lm")

    def scores(self, rect, values, grade, rating):
        x, y, r, b = rect
        self.glass(rect, 31, 99, 13, blur=13)
        inset = 22 if self.d else 15
        x, r = x + inset, r - inset
        if not self.p:
            self.text((x, y + (18 if self.d else 11)), self.t("综合评分", "Overall score"),
                      16 if self.d else 12, MUTED, 650)
        sy = y + (39 if self.d else 22 if self.l else 12)
        total = str(sum(values))
        size = 96 if self.d else 55 if self.l else 56
        self.text((x, sy), total, size, WHITE, "display")
        self.text((x + self.measure(total, size, "display") + 8, sy + (62 if self.d else 33)),
                  "/ 100", 22 if self.d else 15, MUTED, "display")
        badge_size = 52 if self.d else 41
        bx = r - badge_size
        color = RED if grade == "D" else YELLOW
        self.glass((bx, sy + 1, bx + badge_size, sy + 1 + badge_size), 205, 172, 11)
        self.line([(bx + 5, sy + badge_size + 1), (bx + 23, sy + badge_size + 1)], color, 2)
        self.text((bx + badge_size / 2, sy + 2 + badge_size / 2), grade, 31 if self.d else 25, DARK,
                  "display", "mm")
        self.text((bx - 12, sy + badge_size / 2), rating, 21 if self.d else 14, WHITE, 750, "rm")

        labels = (self.t("自车完好程度", "Vehicle condition"), self.t("车内人员安全", "Occupant safety"),
                  self.t("其他车辆及人员安全", "Safety of other road users"), self.t("紧急反应", "Emergency response"),
                  self.t("操作合理性", "Control decisions"))
        maxima = (40, 25, 15, 10, 10)
        start = y + (158 if self.d else 83 if self.l else 77)
        step = (b - start - (17 if self.d else 9)) // 5
        for i, (label, score, maximum) in enumerate(zip(labels, values, maxima)):
            yy = start + i * step
            self.line([(x, yy), (r, yy)])
            self.text((x, yy + step // 2), label, 15 if self.d else 12, WHITE, 550, "lm")
            value = f"{score} / {maximum}"
            self.text((r, yy + step // 2), value, 18 if self.d else 13, WHITE, "display", "rm")
            width = 96 if self.d else 51 if self.l else 39
            right = r - (76 if self.d else 55 if self.l else 49)
            if self.measure(label, 15 if self.d else 12, 550) + x + 7 < right - width:
                mid = yy + step // 2
                self.box((right - width, mid - 1, right, mid + 2), LINE, radius=1)
                if score:
                    self.box((right - width, mid - 1, right - width + round(width * score / maximum), mid + 2),
                             YELLOW, radius=1)

    def score_result(self, state):
        labels = {
            "score": (("严重碰撞", "Severe collision"), 30, "6.24", 1, (28, 18, 12, 8, 7), "B",
                      ("表现良好", "Good performance")),
            "total-loss": (("车辆报废", "Vehicle totaled"), 100, "10.42", 2, (0, 12, 8, 6, 6), "D",
                           ("高危驾驶", "High-risk driving")),
            "clean-score": (("主动结束", "Drive ended"), 0, "8.73", 4, (40, 25, 15, 9, 8), "S",
                            ("完美避险", "Perfect avoidance")),
        }
        reason, damage, km, avoided, values, grade, rating = labels[state]
        self.review_scene("mountain")
        self.nav()
        self.heading(self.t("驾驶结算", "Drive results"), self.t(*reason))
        if self.d:
            vehicle, score = (48, 163, 820, 688), (838, 163, 1392, 688)
            footer = 717
        elif self.l:
            vehicle, score = (24, 99, 416, 323), (428, 99, 820, 323)
            footer = 336
        else:
            vehicle, score = (20, 121, 370, 352), (20, 366, 370, 661)
            footer = 680
        self.inspect_vehicle(state, vehicle, damage, km, avoided)
        self.scores(score, values, grade, self.t(*rating))
        labels = ((self.t("查看复盘", "View review"), "primary"),
                  (self.t("回放最后一次险情", "Replay last incident"), "secondary"),
                  (self.t("再来一局", "Drive again"), "secondary"),
                  (self.t("返回首页", "Back to home"), "quiet"))
        self.actions(footer, labels)

    def actions(self, y, labels):
        gap = 10
        content = self.w - 2 * self.m
        h = 50 if self.d else 43 if self.l else 50
        columns = 2 if self.p and len(labels) == 4 else len(labels)
        w = (content - gap * (columns - 1)) // columns
        for i, (label, style) in enumerate(labels):
            self.button(self.m + (i % columns) * (w + gap), y + (i // columns) * (h + gap),
                        w, h, label, style, size=16 if self.d else 13)

    def unscored(self):
        self.review_scene()
        self.nav()
        heading = self.t("驾驶已结束", "Drive ended")
        self.heading(heading)
        x = self.m
        y = 157 if self.d else 101 if self.l else 127
        r = self.w - self.m
        bottom = 659 if self.d else 314 if self.l else 651
        self.picture("expressway", (x, y, r, bottom), (.5, .55), 8)
        self.shade((x + 1, y + 1, r - 1, bottom - 1), 188, 213)
        left = x + (32 if self.d else 21)
        ty = y + (36 if self.d else 20)
        self.text((left, ty), self.t("首次险情前结束", "Ended before the first incident"),
                  27 if self.d else 18, WHITE, 750)
        self.wrap(left, ty + (47 if self.d else 33), self.t("本局无险情可回放。", "This drive has no incident to replay."),
                  16 if self.d else 13, r - left - 15, WHITE)
        values = ((self.t("行驶里程", "Distance driven"), "0.42", "km"),
                  (self.t("累计车损", "Total damage"), "0", "%"))
        for i, (label, number, unit) in enumerate(values):
            ox = left if self.p else left + i * (self.w // 3)
            oy = y + (154 + i * 124 if self.p else 200 if self.d else 99)
            self.text((ox, oy), label, 17 if self.d else 14, WHITE, 650)
            size = 87 if self.d else 53
            self.text((ox, oy + 29), number, size, YELLOW, "display")
            self.text((ox + self.measure(number, size, "display") + 7, oy + (84 if self.d else 63)),
                      unit, 19 if self.d else 15, WHITE, "display")
        self.actions(691 if self.d else 331 if self.l else 676,
                     ((self.t("再来一局", "Drive again"), "primary"), (self.t("返回首页", "Back to home"), "secondary")))

    def timeline(self):
        self.review_scene("mountain")
        self.nav(self.t("返回结算", "Back to results"))
        self.heading(self.t("险情复盘", "Incident review"), self.t("本局 3 次险情", "3 incidents"))
        sy = 163 if self.d else 99 if self.l else 119
        height, step = (161, 178) if self.d else (78, 86) if self.l else (195, 207)
        x, r = self.m, self.w - self.m
        for i, (names, scene, timestamp, result, color, details) in enumerate(EVENTS):
            y = sy + step * i
            self.glass((x, y, r, y + height), 27, 89, 12)
            if self.p:
                self.picture(scene, (x + 10, y + 10, x + 109, y + 68), radius=4)
                self.text((x + 121, y + 11), timestamp, 13, YELLOW, "mono")
                self.text((x + 121, y + 29), self.t(*names), 17, WHITE, 800)
                self.text((x + 121, y + 52), self.t(*result), 12, color, 650)
                for j, detail in enumerate(details):
                    yy = y + 83 + 20 * j
                    self.pen.ellipse((x + 14, yy + 5, x + 19, yy + 10), fill=YELLOW if j == 0 else MUTED)
                    self.text((x + 27, yy), self.t(*detail), 12, WHITE)
                self.button(x + 10, y + 146, r - x - 20, 42,
                            self.t("重试这次险情", "Retry this incident"), "glass", "return")
                continue
            img_w = 222 if self.d else 93
            self.picture(scene, (x + 9, y + 9, x + img_w + 9, y + height - 9), radius=4)
            tx = x + img_w + (27 if self.d else 19)
            self.text((tx, y + (17 if self.d else 9)), timestamp, 17 if self.d else 11, YELLOW, "mono")
            self.text((tx + (75 if self.d else 50), y + (13 if self.d else 7)), self.t(*names),
                      24 if self.d else 14, WHITE, 800)
            action_w = 182 if self.d else 141
            rx = r - action_w - (20 if self.d else 10)
            self.text((r - (20 if self.d else 11), y + (17 if self.d else 11)), self.t(*result),
                      15 if self.d else 11, color, 700, "rt")
            if self.l:
                fragments = (details[0], details[1], details[2])
                self.text((tx, y + 28), "  ·  ".join(self.t(*a) for a in fragments[:2]), 11, MUTED)
                self.text((tx, y + 49), self.t(*fragments[2]), 11, WHITE)
            else:
                offsets = (0, 260, 506)
                self.line([(tx + 6, y + 76), (tx + offsets[-1] + 9, y + 76)], LINE)
                for j, detail in enumerate(details):
                    cx = tx + offsets[j]
                    self.pen.ellipse((cx + 2, y + 72, cx + 10, y + 80), fill=YELLOW if j == 0 else MUTED)
                    self.wrap(cx, y + 91, self.t(*detail), 16, 225)
            self.button(rx, y + (87 if self.d else 34), action_w, 43 if self.d else 34,
                        self.t("重试这次险情", "Retry this incident"), "glass", "return")

    def replay(self, paused):
        self.road_frame("cockpit" if paused else "cargo", replay=True)
        if paused:
            self.gauge(81, replay=True)
            if self.p:
                self.picture("mirror-center", (127, 173, 263, 210), (.5, .51), 6)
                self.picture("mirror-left", (20, 262, 90, 299), (.5, .51), 5)
                self.picture("mirror-right", (300, 262, 370, 299), (.5, .51), 5)
        self.nav(self.t("退出回放", "Exit replay"))
        self.heading(self.t("回放 · 货物掉落", "Replay · falling cargo"))
        if not paused:
            tag_x = self.m
            self.tag(tag_x, 154 if self.d else 98 if self.l else 119, self.t("最后一次险情", "Last incident"))
        x = self.m
        y = 626 if self.d else 268 if self.l else 635
        w = self.w - 2 * x
        b = self.h - (36 if self.d else 14 if self.l else 30)
        self.glass((x, y, x + w, b), 37, 128, 14, blur=16)
        px, right = x + 20, x + w - 20
        cy = y + (37 if self.d else 29 if self.l else 44)
        progress = (3.4 if paused else 5.9) / 8.4
        self.line([(px, cy), (right, cy)], "#58686A", 3)
        point = px + round((right - px) * progress)
        self.line([(px, cy), (point, cy)], YELLOW, 3)
        for fraction in (.25, .55, .77):
            fx = px + round((right - px) * fraction)
            self.pen.ellipse((fx - 3, cy - 3, fx + 3, cy + 3), fill=WHITE)
        self.pen.ellipse((point - 7, cy - 7, point + 7, cy + 7), fill=YELLOW, outline=DARK, width=1)
        self.text((px, cy - 11), "00:03.4" if paused else "00:05.9", 13, WHITE, "mono", "lb")
        self.text((right, cy - 11), "00:08.4", 13, MUTED, "mono", "rb")
        row = cy + (25 if self.d else 13 if self.l else 31)
        self.button(px, row, 47, 47 if not self.l else 43, "", "primary", "play" if paused else "pause")
        self.text((px + 59, row + 22),
                  self.t("已暂停", "Paused") if paused else self.t("播放中", "Playing"),
                  16 if self.d else 13, WHITE, 650, "lm")
        camera_width = 176 if self.d else 128
        label = self.t("驾驶舱", "Cockpit") if paused else self.t("跟车视角", "Chase")
        self.button(right - camera_width, row, camera_width, 47 if not self.l else 43, label, "glass", "view")
        if self.p:
            self.text((px, row + 70), self.t("拖动进度条定位画面", "Drag the timeline to seek"), 12, MUTED)

    def comparison(self):
        self.review_scene("brake")
        self.nav(self.t("返回结算", "Back to results"))
        self.heading(self.t("练习结果", "Practice results"))
        x, r = self.m, self.w - self.m
        y = 162 if self.d else 99 if self.l else 124
        top_height = 165 if self.d else 73 if self.l else 142
        self.picture("brake", (x, y, r, y + top_height), (.5, .58), 5)
        self.shade((x + 1, y + 1, r - 1, y + top_height - 1), 45, 210)
        self.text((x + 15, y + top_height - 37), self.t("前车急刹", "Sudden braking"), 23 if self.d else 18,
                  WHITE, 800)
        by = y + top_height + 13
        step = 73 if self.d else 40 if self.l else 64
        self.glass((x, by, r, by + step * 3 + 2), 30, 86, 12)
        cx = x + int((r - x) * .57)
        dx = x + int((r - x) * .83)
        self.text((cx, by + step / 2), self.t("原处置", "Original"), 16 if self.d else 12, MUTED, 650, "mm")
        self.text((dx, by + step / 2), self.t("本次练习", "This retry"), 16 if self.d else 12, GREEN, 650, "mm")
        rows = ((self.t("新增车损", "Added damage"), "+10%", "+0%"),
                (self.t("紧急反应", "Reaction time"), "1.8 s", "0.8 s"))
        for i, (label, original, current) in enumerate(rows, 1):
            yy = by + step * i
            self.line([(x + 14, yy), (r - 14, yy)])
            self.text((x + 15, yy + step / 2), label, 18 if self.d else 14, WHITE, 650, "lm")
            self.text((cx, yy + step / 2), original, 33 if self.d else 22, WHITE, "display", "mm")
            self.text((dx, yy + step / 2), current, 33 if self.d else 22, GREEN, "display", "mm")
        self.wrap(x + 2, by + 3 * step + (16 if not self.l else 9),
                  self.t("练习结果不计入本机成绩。", "Practice results are excluded from local records."),
                  15 if self.d else 12, r - x)
        self.actions(700 if self.d else 336 if self.l else 553,
                     ((self.t("再次尝试", "Try again"), "primary"), (self.t("返回结算", "Back to results"), "secondary")))

    def records(self, state):
        self.review_scene()
        self.nav(self.t("返回首页", "Back to home"))
        self.heading(self.t("本机成绩", "Local records"))
        x, r = self.m, self.w - self.m
        if state != "records":
            y = 155 if self.d else 101 if self.l else 127
            b = 665 if self.d else 312 if self.l else 605
            self.glass((x, y, r, b), 27, 98, 11, blur=15)
            cx = self.w // 2
            cy = y + (157 if self.d else 49 if self.l else 123)
            self.icon("chart" if state == "records-empty" else "warn", cx, cy, YELLOW, 2)
            if state == "records-empty":
                title = self.t("还没有成绩", "No records yet")
                description = self.t("完成一局计分驾驶后，成绩会显示在这里。", "Complete a scored drive to see it here.")
            else:
                title = self.t("本机存储不可用", "Local storage unavailable")
                description = self.t("可以继续驾驶并查看本局结果。", "You can still drive and view the current result.")
            self.text((cx, cy + 31), title, 31 if self.d else 22, WHITE, "title", "mt")
            if self.p:
                self.wrap(x + 25, cy + 77, description, 14, r - x - 50)
            else:
                self.text((cx, cy + (76 if self.d else 65)), description, 16 if self.d else 13, MUTED, 450, "mt")
            self.button(cx - 107, cy + (136 if self.d else 101 if self.l else 138), 214,
                        46 if not self.l else 41, self.t("开始驾驶", "Start driving"), "primary", "play")
            return

        header = 157 if self.d else 98 if self.l else 122
        self.text((x, header), self.t("个人最佳", "Personal bests"), 19 if self.d else 14, WHITE, 750)
        y = header + (31 if self.d else 23)
        gap = 10 if self.d else 6
        card = (r - x - gap * 2) // 3
        bests = ((self.t("最高分", "Top score"), "97", "/ 100"),
                 (self.t("最远里程", "Longest drive"), "18.42", "km"),
                 (self.t("最多成功避险", "Most avoided"), "6", self.t("次", "")))
        for i, (label, value, unit) in enumerate(bests):
            xx = x + i * (card + gap)
            self.glass((xx, y, xx + card, y + (86 if self.d else 58 if self.l else 83)), 32, 95, 10)
            self.text((xx + 10, y + 9), label, 14 if self.d else 11, MUTED, 600)
            size = 37 if self.d else 24
            vy = y + (30 if self.d else 25)
            self.text((xx + 10, vy), value, size, YELLOW, "display")
            self.text((xx + 14 + self.measure(value, size, "display"), vy + (17 if self.d else 10)),
                      unit, 13 if self.d else 10, MUTED, 640)
        heading_y = 293 if self.d else 189 if self.l else 257
        self.text((x, heading_y), self.t("最近 10 局", "Last 10 drives"), 22 if self.d else 17, WHITE, 800)
        table_y = heading_y + (42 if self.d else 29 if self.l else 35)
        data = (
            ("16  20:42", 73, "B", "6.24", 30, 1, 2),
            ("16  20:29", 97, "S", "8.73", 0, 4, 0),
            ("16  20:10", 32, "D", "10.42", 100, 2, 1),
            ("16  19:57", 94, "A", "18.42", 4, 5, 2),
            ("16  19:38", 86, "A", "12.62", 12, 6, 1),
            ("16  19:22", 66, "C", "2.61", 42, 1, 0),
            ("15  23:12", 76, "B", "5.70", 21, 2, 0),
            ("15  22:47", 51, "D", "4.27", 57, 0, 1),
            ("15  22:35", 82, "B", "5.38", 16, 2, 2),
            ("15  22:14", 88, "A", "9.72", 9, 3, 0),
        )
        if self.p:
            self.record_cards(data[:5], x, r, table_y)
        else:
            self.record_table(data if self.d else data[:3], x, r, table_y)

    def record_cards(self, data, x, r, y):
        h = 93
        for i, (date, points, grade, km, damage, avoided, event) in enumerate(data):
            yy = y + i * (h + 8)
            self.glass((x, yy, r, yy + h), 26, 80, 9)
            self.text((x + 11, yy + 11), f"12/{date}", 13, MUTED, "mono")
            self.text((x + 11, yy + 33), self.t(*EVENTS[event][0]), 15, WHITE, 700)
            self.text((r - 12, yy + 13), f"{points}  {grade}", 23, YELLOW, "display", "rt")
            distance = self.t(f"{km} km · 车损 {damage}% · 避险 {avoided}",
                              f"{km} km · {damage}% damage · {avoided} avoided")
            self.text((x + 11, yy + 64), distance, 12, MUTED)
        self.scroll_indicator(r + 5, y, y + 495, .50)

    def record_table(self, data, x, r, y):
        labels = (self.t("结束时间", "Ended"), self.t("得分 / 等级", "Score / grade"), self.t("里程", "Distance"),
                  self.t("车损", "Damage"), self.t("避险", "Avoided"), self.t("险情摘要", "Incident summary"))
        widths = (.02, .20, .38, .52, .65, .77)
        columns = [x + (r - x) * width for width in widths]
        self.glass((x, y, r, y + 27), 37, 73, 6)
        for cx, label in zip(columns, labels):
            self.text((cx, y + 7), label, 13 if self.d else 11, MUTED, 650)
        step = 41 if self.d else 35
        for i, (date, points, grade, km, damage, avoided, event) in enumerate(data):
            yy = y + 32 + i * step
            self.line([(x, yy + step - 1), (r, yy + step - 1)])
            values = (f"12/{date}", f"{points}   {grade}", f"{km} km", f"{damage}%", str(avoided),
                      self.t(*EVENTS[event][0]))
            for j, (cx, value) in enumerate(zip(columns, values)):
                self.text((cx, yy + (8 if self.d else 7)), value, 15 if self.d else 12,
                          YELLOW if j == 1 else WHITE, 600 if j == 5 else "mono")
        if self.l:
            self.scroll_indicator(r + 5, y + 33, y + 31 + len(data) * step, .30)

    def scroll_indicator(self, x, y, b, ratio):
        self.box((x, y, x + 2, b), LINE, radius=1)
        self.box((x, y, x + 2, y + int((b - y) * ratio)), MUTED, radius=1)

    def render(self, state):
        if state == "home":
            self.home()
        elif state in ("loading", "load-error"):
            self.startup(state)
        elif state == "controls":
            self.controls()
        elif state in ("settings", "pause-settings", "settings-off"):
            self.settings(state)
        elif state == "pause":
            self.pause()
        elif state == "highlight":
            self.highlight()
        elif state in ("score", "total-loss", "clean-score"):
            self.score_result(state)
        elif state == "unscored":
            self.unscored()
        elif state == "timeline":
            self.timeline()
        elif state in ("replay", "replay-paused"):
            self.replay(state == "replay-paused")
        elif state == "comparison":
            self.comparison()
        elif state.startswith("records"):
            self.records(state)
        else:
            self.drive(state)
        return self.image


def overview():
    width, height = 1680, 1390
    image = Image.new("RGB", (width, height), BG)
    pen = ImageDraw.Draw(image, "RGBA")
    pen.polygon([(62, 92), (78, 60), (91, 60), (75, 92)], fill=YELLOW)
    pen.polygon([(87, 92), (103, 60), (116, 60), (100, 92)], fill=YELLOW)
    title, (dx, dy) = angled_text("临界车距", 49, "lt")
    image.paste(WHITE, (139 + dx, 55 + dy), title)
    pen.text((139, 119), "CRITICAL DISTANCE", font=font(26, "display"), fill=MUTED, anchor="lt")
    pen.text((1618, 77), "首版 UI 设计总览", font=font(26, 700), fill=WHITE, anchor="rt")
    pen.text((1618, 119), "30 个状态 · 3 种布局 · 2 种语言", font=font(18, 500), fill=MUTED, anchor="rt")
    pen.line((60, 171, 1620, 171), fill=LINE)

    def place(state, device, language, x, y, w, label):
        im = Image.open(ROOT / "screens" / device / language / f"{state}.png")
        h = round(w * im.height / im.width)
        image.paste(im.resize((w, h), Image.Resampling.LANCZOS), (x, y))
        pen.rectangle((x, y, x + w - 1, y + h - 1), outline=LINE, width=2)
        pen.text((x, y + h + 15), label, font=font(16, 650), fill=MUTED, anchor="lt")

    place("home", "desktop", "zh", 60, 204, 955, "首页 · 双语游戏名与一键接管")
    place("score", "desktop", "zh", 1042, 204, 578, "计分结算 · 外观损伤与五项评分")
    place("merge", "desktop", "zh", 1042, 584, 578, "旁车加塞 · 来险方向与自动慢动作")
    place("replay", "landscape", "zh", 60, 810, 574, "横屏回放 · 播放、拖动与双视角")
    place("pause-settings", "landscape", "en", 60, 1134, 280, "横屏设置 · 英文版")
    place("comparison", "landscape", "zh", 354, 1134, 280, "重试对照 · 车损与反应时间")
    place("cockpit", "portrait", "zh", 658, 810, 169, "竖屏驾驶舱")
    place("timeline", "portrait", "en", 846, 810, 169, "竖屏险情复盘")
    place("score", "portrait", "zh", 1042, 972, 176, "竖屏计分结算")
    place("records", "portrait", "zh", 1243, 972, 176, "竖屏本机成绩")
    place("practice", "portrait", "en", 1444, 972, 176, "竖屏重试接管")
    image.save(ROOT / "overview.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", choices=list(SIZES))
    parser.add_argument("--language", choices=["zh", "en"])
    parser.add_argument("--state", choices=[state[0] for state in STATES])
    args = parser.parse_args()
    for device in (args.device,) if args.device else SIZES:
        for language in (args.language,) if args.language else ("zh", "en"):
            output = ROOT / "screens" / device / language
            output.mkdir(parents=True, exist_ok=True)
            for key, *_ in STATES:
                if args.state and args.state != key:
                    continue
                Artboard(device, language).render(key).save(output / f"{key}.png", compress_level=6)
            print(f"Rendered {device}/{language}", flush=True)
    if not (args.state or args.device or args.language):
        overview()
        catalog = json.dumps(STATES, ensure_ascii=False, indent=2)
        (ROOT / "catalog.js").write_text(f"const screens = {catalog};\n", encoding="utf-8")


if __name__ == "__main__":
    main()
