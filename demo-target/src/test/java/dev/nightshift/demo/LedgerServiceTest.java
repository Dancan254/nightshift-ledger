package dev.nightshift.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;

class LedgerServiceTest {

    private final LedgerService service = new LedgerService();

    @Test
    void processesItems() {
        LedgerService.Summary result = service.processList(List.of("a", "b", "c"));
        assertEquals(3, result.count());
        assertTrue(result.greeting().contains("NightShift"));
    }

    @Test
    void handlesAnEmptyList() {
        assertEquals(0, service.processList(List.of()).count());
    }

    @Test
    void handlesNullItems() {
        assertEquals(0, service.processList(null).count());
    }

    @Test
    void sumsNumbers() {
        assertEquals(10, service.sumAll(List.of(1, 2, 3, 4)));
    }

    @Test
    void returnsZeroForAnEmptyList() {
        assertEquals(0, service.sumAll(List.of()));
    }

    @Test
    void sumsNegativeNumbers() {
        assertEquals(0, service.sumAll(List.of(-5, 5)));
    }

    @Test
    void detectsPalindromesIgnoringCaseAndPunctuation() {
        assertTrue(service.isPalindrome("racecar"));
        assertTrue(service.isPalindrome("A man, a plan, a canal: Panama"));
    }

    @Test
    void rejectsNonPalindromes() {
        assertFalse(service.isPalindrome("hello"));
        assertFalse(service.isPalindrome("NightShift"));
    }
}
