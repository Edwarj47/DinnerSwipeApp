import type { Product, ProductSubscription } from "expo-iap";
import type { NativeBillingContext } from "@/services/nativeBillingTypes";
import { monthlyStoreProduct } from "@/services/storeProducts";

const context: NativeBillingContext = { account_id: "fixture", apple: {
  enabled: true, product_id: "premium", account_token: "binding",
}, google: { enabled: true, product_id: "premium", base_plan_id: "monthly", account_token: "binding" } };
const choose = (product: Record<string, unknown>, provider: "apple" | "google") =>
  monthlyStoreProduct([product] as unknown as (Product | ProductSubscription)[], provider, context[provider]);

test("Apple exposes only the plain monthly product and its localized price", () => {
  const product = { id: "premium", type: "subs", platform: "ios", displayPrice: "EUR 9,99",
    subscriptionPeriodUnitIOS: "month", subscriptionPeriodNumberIOS: "1" };
  expect(choose(product, "apple")).toEqual({ id: "premium", price: "EUR 9,99" });
  for (const changes of [
    { subscriptionPeriodUnitIOS: "year" }, { subscriptionPeriodNumberIOS: "12" },
    { subscriptionPeriodUnitIOS: undefined }, { platform: "android" },
    { introductoryPricePaymentModeIOS: "free-trial" },
    { introductoryPricePaymentModeIOS: "pay-as-you-go" },
    { pricingTermsIOS: [{ commitmentInfo: { period: { unit: "year", value: 1 } } }] },
    { id: "different-product" },
  ]) expect(choose({ ...product, ...changes }, "apple")).toBeNull();
});

test("Google uses only the configured monthly base plan with one recurring phase", () => {
  const phase = { billingPeriod: "P1M", recurrenceMode: 1, formattedPrice: "$9.99" };
  const offer = { basePlanIdAndroid: "monthly", offerTokenAndroid: "base-plan-token",
    pricingPhasesAndroid: { pricingPhaseList: [phase] } };
  const product = { id: "premium", type: "subs", platform: "android", subscriptionOffers: [offer] };
  expect(choose(product, "google")).toEqual({ id: "premium", price: "$9.99", offerToken: "base-plan-token" });
  for (const changes of [
    { basePlanIdAndroid: "annual" }, { offerTokenAndroid: null },
    { installmentPlanDetailsAndroid: { commitmentPaymentsCount: 12 } },
    { pricingPhasesAndroid: { pricingPhaseList: [{ ...phase, billingPeriod: "P1Y" }] } },
    { pricingPhasesAndroid: { pricingPhaseList: [{ ...phase, recurrenceMode: 2 }] } },
    { pricingPhasesAndroid: { pricingPhaseList: [{ ...phase, formattedPrice: "Free" }, phase] } },
  ]) expect(choose({ ...product, subscriptionOffers: [{ ...offer, ...changes }] }, "google")).toBeNull();
});

test("an absent product never produces a price or purchase token", () => {
  expect(monthlyStoreProduct(null, "apple", context.apple)).toBeNull();
  expect(monthlyStoreProduct([], "google", context.google)).toBeNull();
});
