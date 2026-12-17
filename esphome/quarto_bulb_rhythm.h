// Daily rhythm helpers for quarto-bulb-1 (ESPHome, BK7231N).
// Included from quarto-bulb-1.yaml (esphome: includes:). Pure parsing/maths, no ESPHome state.
//
// Schedule formats (stored in the bulb's template text entities, max 255 chars):
//   Curve   : "HHMM,bri,cor;HHMM,bri,cor;..."           e.g. "0700,60,70;1800,40,20;2200,5,5"
//   Windows : "HHMM-HHMM,bri,cor;..."                    e.g. "1800-2200,5,5;2200-0600,1,0"
// bri = brightness 1-100 %, cor = colour 0-100 % (0 = warm 2700 K, 100 = cold 6500 K).
// Curve: the light glides linearly between points, wrapping around midnight.
// Windows: inside a window the light holds that level; outside all windows the rhythm does nothing.
#pragma once
#include <string>
#include <vector>
#include <algorithm>
#include <cstdlib>

namespace rhythm {

static const float WARM_K = 2700.0f;
static const float COLD_K = 6500.0f;

struct Point {
  int minute;  // 0..1439
  float bri;   // 1..100
  float cor;   // 0..100
};

struct Window {
  int start;  // 0..1439
  int end;    // 0..1439 (end == start means all day)
  float bri;
  float cor;
};

inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

inline float cor_to_kelvin(float cor) { return WARM_K + clampf(cor, 0, 100) / 100.0f * (COLD_K - WARM_K); }
inline float cor_to_mireds(float cor) { return 1000000.0f / cor_to_kelvin(cor); }
inline float kelvin_to_cor(float k) { return clampf((k - WARM_K) / (COLD_K - WARM_K) * 100.0f, 0, 100); }

// "HHMM" -> minutes, or -1 if invalid.
inline int parse_hhmm(const std::string &s) {
  if (s.size() != 4) return -1;
  for (char c : s)
    if (c < '0' || c > '9') return -1;
  int h = (s[0] - '0') * 10 + (s[1] - '0');
  int m = (s[2] - '0') * 10 + (s[3] - '0');
  if (h > 23 || m > 59) return -1;
  return h * 60 + m;
}

inline std::vector<std::string> split(const std::string &s, char sep) {
  std::vector<std::string> out;
  std::string cur;
  for (char c : s) {
    if (c == sep) {
      out.push_back(cur);
      cur.clear();
    } else if (c != ' ') {
      cur += c;
    }
  }
  out.push_back(cur);
  return out;
}

inline bool parse_num(const std::string &s, float lo, float hi, float &out) {
  if (s.empty()) return false;
  char *end = nullptr;
  float v = strtof(s.c_str(), &end);
  if (end == s.c_str() || *end != '\0') return false;
  out = clampf(v, lo, hi);
  return true;
}

// Returns number of valid points (sorted by time); entries that don't parse are skipped.
inline int parse_curve(const std::string &text, std::vector<Point> &pts) {
  pts.clear();
  for (auto &item : split(text, ';')) {
    if (item.empty()) continue;
    auto f = split(item, ',');
    if (f.size() != 3) continue;
    Point p;
    p.minute = parse_hhmm(f[0]);
    if (p.minute < 0) continue;
    if (!parse_num(f[1], 1, 100, p.bri) || !parse_num(f[2], 0, 100, p.cor)) continue;
    pts.push_back(p);
  }
  std::sort(pts.begin(), pts.end(), [](const Point &a, const Point &b) { return a.minute < b.minute; });
  return (int) pts.size();
}

inline int parse_windows(const std::string &text, std::vector<Window> &wins) {
  wins.clear();
  for (auto &item : split(text, ';')) {
    if (item.empty()) continue;
    auto f = split(item, ',');
    if (f.size() != 3) continue;
    auto se = split(f[0], '-');
    if (se.size() != 2) continue;
    Window w;
    w.start = parse_hhmm(se[0]);
    w.end = parse_hhmm(se[1]);
    if (w.start < 0 || w.end < 0) continue;
    if (!parse_num(f[1], 1, 100, w.bri) || !parse_num(f[2], 0, 100, w.cor)) continue;
    wins.push_back(w);
  }
  return (int) wins.size();
}

// Value of the curve at minute-of-day m (fractional). Requires pts non-empty and sorted.
inline void curve_at(const std::vector<Point> &pts, float m, float &bri, float &cor) {
  if (pts.size() == 1) {
    bri = pts[0].bri;
    cor = pts[0].cor;
    return;
  }
  // Find the last point at or before m (wrapping to the last point of the day before).
  int n = (int) pts.size();
  int i = n - 1;
  for (int k = 0; k < n; k++) {
    if (pts[k].minute <= m) i = k;
  }
  const Point &a = pts[i];
  const Point &b = pts[(i + 1) % n];
  float ta = a.minute;
  float tb = b.minute;
  float t = m;
  if (tb <= ta) tb += 1440;      // segment wraps past midnight
  if (t < ta) t += 1440;         // m is after midnight on a wrapping segment
  float span = tb - ta;
  float f = span > 0 ? (t - ta) / span : 0;
  f = clampf(f, 0, 1);
  bri = a.bri + (b.bri - a.bri) * f;
  cor = a.cor + (b.cor - a.cor) * f;
}

// Index of the window containing minute m, or -1. The first matching window wins.
inline int window_at(const std::vector<Window> &wins, int m) {
  for (int i = 0; i < (int) wins.size(); i++) {
    const Window &w = wins[i];
    bool in;
    if (w.start == w.end)
      in = true;
    else if (w.start < w.end)
      in = m >= w.start && m < w.end;
    else
      in = m >= w.start || m < w.end;  // wraps midnight
    if (in) return i;
  }
  return -1;
}

inline std::string hhmm(int minute) {
  char buf[6];
  snprintf(buf, sizeof(buf), "%02d:%02d", (minute / 60) % 24, minute % 60);
  return std::string(buf);
}

}  // namespace rhythm
