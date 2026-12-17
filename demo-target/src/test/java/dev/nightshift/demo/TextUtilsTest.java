package dev.nightshift.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class TextUtilsTest {

    @Test
    void greetsByName() {
        assertEquals("Hello, World!", TextUtils.greet("World"));
    }

    @Test
    void addsNumbers() {
        assertEquals(5, TextUtils.add(2, 3));
        assertEquals(0, TextUtils.add(-1, 1));
    }

    @Test
    void formatsUsdByDefault() {
        String result = TextUtils.formatCurrency(42.5);
        assertTrue(result.contains("42"));
        assertTrue(result.contains("$") || result.contains("USD"));
    }
}
