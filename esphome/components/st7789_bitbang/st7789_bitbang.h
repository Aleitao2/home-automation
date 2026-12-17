#pragma once

#include "esphome/core/component.h"
#include "esphome/core/hal.h"
#include "esphome/components/display/display_buffer.h"

namespace esphome::st7789_bitbang {

// ST7789 over bit-banged SPI (mode 3, MSB first, write only).
// Frame buffer is 8-bit RGB332 (1 byte/pixel: 57.6 KB at 240x240); sent to the panel as RGB565.
//
// Only rows that really changed are sent. Lambdas usually start with it.fill(BLACK) and redraw
// everything, so "pixel was written" says nothing; instead each row's hash is compared with the
// hash of what the panel already shows (4 bytes per row). Changed rows go out a slice per loop().
class ST7789BitBang : public display::DisplayBuffer {
 public:
  void set_clk_pin(GPIOPin *pin) { this->clk_pin_ = pin; }
  void set_mosi_pin(GPIOPin *pin) { this->mosi_pin_ = pin; }
  void set_dc_pin(GPIOPin *pin) { this->dc_pin_ = pin; }
  void set_reset_pin(GPIOPin *pin) { this->reset_pin_ = pin; }
  void set_cs_pin(GPIOPin *pin) { this->cs_pin_ = pin; }
  void set_dimensions(uint16_t width, uint16_t height) {
    this->width_ = width;
    this->height_ = height;
  }
  void set_offsets(uint16_t x, uint16_t y) {
    this->offset_x_ = x;
    this->offset_y_ = y;
  }
  void set_invert_colors(bool invert) { this->invert_colors_ = invert; }
  void set_max_flush_time(uint32_t ms) { this->max_flush_time_ = ms; }

  void setup() override;
  void loop() override;
  void update() override;
  void dump_config() override;
  void fill(Color color) override;
  float get_setup_priority() const override { return setup_priority::PROCESSOR; }
  display::DisplayType get_display_type() override { return display::DisplayType::DISPLAY_TYPE_COLOR; }

 protected:
  int get_width_internal() override { return this->width_; }
  int get_height_internal() override { return this->height_; }
  void draw_absolute_pixel_internal(int x, int y, Color color) override;

  uint32_t row_hash_(int y) const;
  void write_byte_(uint8_t value);
  void command_(uint8_t cmd);
  void data_(uint8_t value);
  void set_window_(uint16_t x0, uint16_t y0, uint16_t x1, uint16_t y1);

  GPIOPin *clk_pin_{nullptr};
  GPIOPin *mosi_pin_{nullptr};
  GPIOPin *dc_pin_{nullptr};
  GPIOPin *reset_pin_{nullptr};
  GPIOPin *cs_pin_{nullptr};

  uint16_t width_{240};
  uint16_t height_{240};
  uint16_t offset_x_{0};
  uint16_t offset_y_{0};
  bool invert_colors_{true};
  uint32_t max_flush_time_{15};
  bool ready_{false};

  uint16_t rgb565_lut_[256];

  uint32_t *sent_hash_{nullptr};  // per row: hash of what the panel shows (or will, once sent)
  uint8_t *pending_{nullptr};     // per row: 1 = must be sent
  int pending_count_{0};
  int scan_row_{0};  // where loop() looks for the next pending row
};

}  // namespace esphome::st7789_bitbang
