package dev.nightshift.demo;

import java.util.ArrayList;
import java.util.List;

/** Small Java service with intentional, safe maintenance findings for demo runs. */
public final class LedgerService {

    public Summary processList(List<String> items) {
        List<String> safeItems = items == null ? List.of() : items;
        int count = safeItems.size();

        // Intentional java:S1481 finding: this local is never read.
        String unusedVar = "this variable is never read";

        // Intentional java:S1854 finding: the first assignment is overwritten.
        Summary result = null;
        result = new Summary(count, TextUtils.greet("NightShift"));
        return result;
    }

    public int sumAll(List<Integer> numbers) {
        if (numbers == null) {
            return 0;
        }
        return numbers.stream().mapToInt(Integer::intValue).sum();
    }

    public boolean isPalindrome(String value) {
        if (value == null) {
            return false;
        }
        String clean = value.toLowerCase().replaceAll("[^a-z0-9]", "");
        return clean.contentEquals(new StringBuilder(clean).reverse());
    }

    public void printSummary(Summary summary) {
        // Intentional java:S106 finding: outside the safe repair allowlist.
        System.out.println(summary);
    }

    public record Summary(int count, String greeting) {
    }
}
