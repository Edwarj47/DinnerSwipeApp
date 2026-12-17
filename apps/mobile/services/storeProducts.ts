import type { Product, ProductSubscription } from "expo-iap";
import type { StoreContext, StoreProduct } from "./nativeBillingTypes";

export function monthlyStoreProduct(products: readonly (Product | ProductSubscription)[] | null | undefined,
  provider: "apple" | "google", context: StoreContext): StoreProduct | null {
  const product = products?.find(item => item.id === context.product_id && item.type === "subs");
  if (!product) return null;
  if (provider === "apple") {
    if (product.platform !== "ios" || !("subscriptionPeriodUnitIOS" in product)
      || !("subscriptionPeriodNumberIOS" in product) || product.subscriptionPeriodUnitIOS !== "month"
      || product.subscriptionPeriodNumberIOS !== "1" || product.pricingTermsIOS?.length
      || (product.introductoryPricePaymentModeIOS && product.introductoryPricePaymentModeIOS !== "empty")) return null;
    return { id: product.id, price: product.displayPrice };
  }
  const offers = product.subscriptionOffers?.filter(offer => offer.basePlanIdAndroid === context.base_plan_id
    && !offer.installmentPlanDetailsAndroid && offer.pricingPhasesAndroid?.pricingPhaseList.length === 1
    && offer.pricingPhasesAndroid.pricingPhaseList[0].billingPeriod === "P1M"
    && offer.pricingPhasesAndroid.pricingPhaseList[0].recurrenceMode === 1);
  const offer = offers?.find(item => item.offerTokenAndroid);
  return offer?.offerTokenAndroid ? { id: product.id,
    price: offer.pricingPhasesAndroid!.pricingPhaseList[0].formattedPrice,
    offerToken: offer.offerTokenAndroid } : null;
}
