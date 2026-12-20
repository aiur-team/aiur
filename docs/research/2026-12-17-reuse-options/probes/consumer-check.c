// Independent arithmetic and assertions shared by native examples and CBMC.
#include <assert.h>
#include "consumer-transfer.h"

static void check(uint16_t src, uint16_t dst, uint16_t n, uint16_t capacity) {
    bool valid = n > 0 && n <= src && (uint32_t)dst + n <= capacity;
    Transfer actual = move_items(src, dst, n, capacity);
    assert(actual.moved == valid);
    assert((uint32_t)actual.left + actual.right == (uint32_t)src + dst);
    assert(actual.right <= capacity);
    if (actual.moved) {
        assert((uint32_t)actual.left + n == src);
        assert(actual.right == (uint32_t)dst + n);
    } else {
        assert(actual.left == src && actual.right == dst);
    }
}

#ifdef __CPROVER__
extern uint16_t nondet_u16(void);
int main(void) {
    uint16_t src = nondet_u16(), dst = nondet_u16();
    uint16_t n = nondet_u16(), capacity = nondet_u16();
    __CPROVER_assume(dst <= capacity);
    check(src, dst, n, capacity);
    return 0;
}
#else
#include <stdio.h>
static int sample(uint16_t dst, uint16_t capacity) {
    int count = 0;
    for (uint16_t src = 0; src <= 8; src++)
        for (uint16_t n = 0; n <= 9; n++) {
            check(src, dst, n, capacity);
            count++;
        }
    return count;
}

int main(void) {
    int count = 0;
    for (uint16_t capacity = 0; capacity <= 8; capacity++)
        for (uint16_t dst = 0; dst <= capacity; dst++)
            count += sample(dst, capacity);
    assert(count == 4050);
    printf("%d small cases passed\n", count);
#ifdef REPLAY
    check(1, 65535, 1, 65535);
    puts("Boundary case passed");
#endif
    return 0;
}
#endif
