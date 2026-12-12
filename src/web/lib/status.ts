import type { DeliveryRecord } from "../../shared/types";
import type { PillTone } from "../components/pill";
import type { ToastInput } from "../hooks/use-toast";

export const deliveryAcceptedToast = (delivery: DeliveryRecord): ToastInput =>
  delivery.historySaved === false
    ? {
        title: "Email accepted",
        description: "Delivery history could not be updated. The email may still appear as pending. No need to resend.",
        variant: "warning",
      }
    : {
        title: "Email accepted",
        description: "Amazon may still reject it if the sender is not approved.",
        variant: "success",
      };

export const DELIVERY_STATUS_PILLS: Record<
  DeliveryRecord["status"],
  { label: string; tone: PillTone }
> = {
  pending: { label: "Pending", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};
