import { Platform } from "react-native";
import type { NativeBillingContext } from "./nativeBillingTypes";
import type { StoreAdapter } from "./storeBilling";
import { monthlyStoreProduct } from "./storeProducts";

export const storeProvider = Platform.OS === "ios" ? "apple" : Platform.OS === "android" ? "google" : null;
const sdk = () => import("expo-iap");
function contextFor(context: NativeBillingContext) {
  if (!storeProvider) throw new Error("This device does not support store purchases.");
  return context[storeProvider];
}

export const storeAdapter: StoreAdapter = {
  async connect(success, failure) {
    const iap = await sdk();
    const updates = iap.purchaseUpdatedListener(success);
    const errors = iap.purchaseErrorListener(error => {
      failure(error.code === iap.ErrorCode.UserCancelled ? "Purchase cancelled." : "The store could not complete the purchase.");
    });
    try {
      if (!await iap.initConnection()) throw new Error("Store connection unavailable.");
    } catch (error) {
      updates.remove(); errors.remove();
      throw error;
    }
    return () => { updates.remove(); errors.remove(); void iap.endConnection().catch(() => undefined); };
  },
  async products(context) {
    const config = contextFor(context);
    const products = await (await sdk()).fetchProducts({ skus: [config.product_id], type: "subs" });
    return monthlyStoreProduct(products, storeProvider!, config);
  },
  async buy(context, product) {
    const config = contextFor(context);
    await (await sdk()).requestPurchase({ type: "subs", request: storeProvider === "apple"
      ? { apple: { sku: product.id, appAccountToken: config.account_token } }
      : { google: { skus: [product.id], obfuscatedAccountId: config.account_token,
        subscriptionOffers: [{ sku: product.id, offerToken: product.offerToken! }] } } });
  },
  async restore() {
    const iap = await sdk();
    await iap.restorePurchases();
    return iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true });
  },
  async finish(purchase) {
    // Google acknowledgement is server-owned, with a durable retry queue.
    if (storeProvider === "apple") await (await sdk()).finishTransaction({ purchase, isConsumable: false });
  },
  async available() { return (await sdk()).getAvailablePurchases({ onlyIncludeActiveItemsIOS: true }); },
  async manage(context) {
    await (await sdk()).deepLinkToSubscriptions({ skuAndroid: contextFor(context).product_id,
      packageNameAndroid: "dev.dcss.dinnerswipe" });
  }
};
