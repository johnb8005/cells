import React, { useEffect } from "react";
import { ToastContainer, useToast } from "./Toast";
import { validationNotice } from "../engine/validationOps";

/** Says why typed input was refused (or kept but flagged) by data validation. */
export function ValidationNotices() {
  const { toasts, addToast, dismissToast } = useToast();
  useEffect(
    () =>
      validationNotice.subscribe((message, rejected) =>
        addToast(
          "error",
          rejected
            ? `Not allowed here. ${message}`
            : `Kept, but invalid here. ${message}`,
        ),
      ),
    // addToast only appends to state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return <ToastContainer toasts={toasts} onDismiss={dismissToast} />;
}
