// Synthetic downstream game rule. The caller checks dst <= capacity.
#include <stdbool.h>
#include <stdint.h>

typedef struct { bool moved; uint16_t left, right; } Transfer;

static Transfer move_items(uint16_t src, uint16_t dst, uint16_t n, uint16_t capacity) {
    if (n == 0 || n > src || n > capacity - dst)
        return (Transfer){ false, src, dst };
    return (Transfer){ true, src - n, dst + n };
}
