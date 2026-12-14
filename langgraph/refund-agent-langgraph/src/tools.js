import { orders } from "./data.js";

export function lookupOrderTool(orderId) {
  const order = orders[orderId];
  return order ? { ...order } : null; // return a copy so the caller can't change our data
}

export function issueRefundTool(orderId) {
  const order = orders[orderId];
  order.refunded = true;
  return `refund-${orderId}-${order.price}`; // fake refund id
}
