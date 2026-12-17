#include "st7789_bitbang.h"

#include <cstring>

#include "esphome/core/log.h"
#include "esphome/components/display/display_color_utils.h"

namespace esphome::st7789_bitbang {

static const char *const TAG = "st7789_bitbang";

static const uint8_t ST7789_SWRESET = 0x01;
static const uint8_t ST7789_SLPOUT = 0x11;
static const uint8_t ST7789_NORON = 0x13;
static const uint8_t ST7789_INVOFF = 0x20;
static const uint8_t ST7789_INVON = 0x21;
static const uint8_t ST7789_DISPON = 0x29;
static const uint8_t ST7789_CASET = 0x2A;
static const uint8_t ST7789_RASET = 0x2B;
static const uint8_t ST7789_RAMWR = 0x2C;
static const uint8_t ST7789_MADCTL = 0x36;
static const uint8_t ST7789_COLMOD = 0x3A;

void ST7789BitBang::setup() {
  this->clk_pin_->setup();
  this->mosi_pin_->setup();
  this->dc_pin_->setup();
  this->clk_pin_->digital_write(true);  // SPI mode 3: clock idles high
  this->mosi_pin_->digital_write(false);
  this->dc_pin_->digital_write(true);
  if (this->cs_pin_ != nullptr) {
    this->cs_pin_->setup();
    this->cs_pin_->digital_write(false);  // only device on the bus: keep it selected
  }

  for (int i = 0; i < 256; i++)
    this->rgb565_lut_[i] = display::ColorUtil::color_to_565(display::ColorUtil::rgb332_to_color(i));

  this->init_internal_(this->width_ * this->height_);  // clears the buffer to black
  if (this->buffer_ == nullptr) {
    this->mark_failed();
    return;
  }

  if (this->reset_pin_ != nullptr) {
    this->reset_pin_->setup();
    this->reset_pin_->digital_write(true);
    delay(5);
    this->reset_pin_->digital_write(false);
    delay(10);
    this->reset_pin_->digital_write(true);
    delay(120);
  } else {
    this->command_(ST7789_SWRESET);
    delay(150);
  }
  this->command_(ST7789_SLPOUT);
  delay(120);
  this->command_(ST7789_COLMOD);
  this->data_(0x55);  // 16 bit/pixel
  this->command_(ST7789_MADCTL);
  this->data_(0x00);  // RGB order, no mirroring (rotation is done in software)
  this->command_(this->invert_colors_ ? ST7789_INVON : ST7789_INVOFF);
  this->command_(ST7789_NORON);
  delay(10);
  this->command_(ST7789_DISPON);
  delay(10);

  // Panel RAM is random after reset: send the whole (black) buffer once.
  this->sent_hash_ = new uint32_t[this->height_];
  this->pending_ = new uint8_t[this->height_];
  for (int y = 0; y < this->height_; y++) {
    this->sent_hash_[y] = this->row_hash_(y);
    this->pending_[y] = 1;
  }
  this->pending_count_ = this->height_;
  this->scan_row_ = 0;
  this->ready_ = true;
}

void ST7789BitBang::dump_config() {
  LOG_DISPLAY("", "ST7789 (bit-banged SPI)", this);
  ESP_LOGCONFIG(TAG, "  Size: %ux%u, offset %u,%u, invert colors: %s, max flush time: %u ms", this->width_,
                this->height_, this->offset_x_, this->offset_y_, YESNO(this->invert_colors_),
                (unsigned) this->max_flush_time_);
  LOG_PIN("  CLK Pin: ", this->clk_pin_);
  LOG_PIN("  MOSI Pin: ", this->mosi_pin_);
  LOG_PIN("  DC Pin: ", this->dc_pin_);
  LOG_PIN("  Reset Pin: ", this->reset_pin_);
  LOG_PIN("  CS Pin: ", this->cs_pin_);
  LOG_UPDATE_INTERVAL(this);
  if (this->is_failed())
    ESP_LOGE(TAG, "  Could not allocate the %u byte frame buffer", (unsigned) (this->width_ * this->height_));
}

uint32_t ST7789BitBang::row_hash_(int y) const {
  // FNV-1a over one row of the 8-bit buffer.
  const uint8_t *row = this->buffer_ + y * this->width_;
  uint32_t h = 2166136261u;
  for (int x = 0; x < this->width_; x++) {
    h ^= row[x];
    h *= 16777619u;
  }
  return h;
}

void ST7789BitBang::update() {
  if (!this->ready_)
    return;
  this->do_update_();  // runs the lambda / page into the buffer
  for (int y = 0; y < this->height_; y++) {
    const uint32_t h = this->row_hash_(y);
    if (h == this->sent_hash_[y])
      continue;
    this->sent_hash_[y] = h;
    if (!this->pending_[y]) {
      this->pending_[y] = 1;
      this->pending_count_++;
    }
  }
}

void ST7789BitBang::loop() {
  if (!this->ready_ || this->pending_count_ == 0)
    return;
  const uint32_t start = millis();
  while (this->pending_count_ > 0) {
    // Next pending row from where we stopped, then the run of pending rows after it.
    int y0 = this->scan_row_;
    while (!this->pending_[y0])
      y0 = (y0 + 1) % this->height_;
    int y1 = y0;
    while (y1 + 1 < this->height_ && this->pending_[y1 + 1])
      y1++;

    this->set_window_(0, y0, this->width_ - 1, y1);
    this->command_(ST7789_RAMWR);
    int y = y0;
    bool out_of_time = false;
    for (; y <= y1 && !out_of_time; y++) {
      const uint8_t *row = this->buffer_ + y * this->width_;
      for (int x = 0; x < this->width_; x++) {
        const uint16_t c = this->rgb565_lut_[row[x]];
        this->write_byte_(c >> 8);
        this->write_byte_(c & 0xFF);
      }
      this->pending_[y] = 0;
      this->pending_count_--;
      out_of_time = millis() - start >= this->max_flush_time_;
    }
    this->scan_row_ = y % this->height_;
    if (out_of_time)
      break;
  }
}

void HOT ST7789BitBang::draw_absolute_pixel_internal(int x, int y, Color color) {
  if (x < 0 || y < 0 || x >= this->width_ || y >= this->height_ || this->buffer_ == nullptr)
    return;
  this->buffer_[y * this->width_ + x] = display::ColorUtil::color_to_332(color);
}

void ST7789BitBang::fill(Color color) {
  if (this->buffer_ != nullptr)
    memset(this->buffer_, display::ColorUtil::color_to_332(color), this->width_ * this->height_);
}

void HOT ST7789BitBang::write_byte_(uint8_t value) {
  // Mode 3: clock idles high, panel samples MOSI on the rising edge.
  for (uint8_t bit = 0x80; bit != 0; bit >>= 1) {
    this->clk_pin_->digital_write(false);
    this->mosi_pin_->digital_write(value & bit);
    this->clk_pin_->digital_write(true);
  }
}

void ST7789BitBang::command_(uint8_t cmd) {
  this->dc_pin_->digital_write(false);
  this->write_byte_(cmd);
  this->dc_pin_->digital_write(true);
}

void ST7789BitBang::data_(uint8_t value) { this->write_byte_(value); }

void ST7789BitBang::set_window_(uint16_t x0, uint16_t y0, uint16_t x1, uint16_t y1) {
  x0 += this->offset_x_;
  x1 += this->offset_x_;
  y0 += this->offset_y_;
  y1 += this->offset_y_;
  this->command_(ST7789_CASET);
  this->data_(x0 >> 8);
  this->data_(x0 & 0xFF);
  this->data_(x1 >> 8);
  this->data_(x1 & 0xFF);
  this->command_(ST7789_RASET);
  this->data_(y0 >> 8);
  this->data_(y0 & 0xFF);
  this->data_(y1 >> 8);
  this->data_(y1 & 0xFF);
}

}  // namespace esphome::st7789_bitbang
