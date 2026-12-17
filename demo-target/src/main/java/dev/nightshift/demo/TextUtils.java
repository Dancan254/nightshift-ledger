package dev.nightshift.demo;

import java.text.NumberFormat;
import java.util.Currency;
import java.util.Locale;

public final class TextUtils {

    private TextUtils() {
    }

    public static String greet(String name) {
        return "Hello, " + name + "!";
    }

    public static int add(int left, int right) {
        return left + right;
    }

    public static String formatCurrency(double amount, String currency) {
        NumberFormat format = NumberFormat.getCurrencyInstance(Locale.US);
        format.setCurrency(Currency.getInstance(currency));
        return format.format(amount);
    }

    public static String formatCurrency(double amount) {
        return formatCurrency(amount, "USD");
    }
}
