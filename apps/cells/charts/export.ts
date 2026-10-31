export async function exportChartAsPNG(
  chartElement: HTMLElement,
  filename: string = "chart.png",
) {
  const html2canvas = (await import("html2canvas")).default;

  const tempContainer = document.createElement("div");
  tempContainer.style.position = "fixed";
  tempContainer.style.left = "-9999px";
  tempContainer.style.top = "0";
  tempContainer.style.backgroundColor = "#ffffff";
  tempContainer.style.padding = "20px";
  document.body.appendChild(tempContainer);

  const clonedChart = chartElement.cloneNode(true) as HTMLElement;
  const originalElements = chartElement.querySelectorAll("*");
  const clonedElements = clonedChart.querySelectorAll("*");

  const rootComputed = window.getComputedStyle(chartElement);
  if (rootComputed.color) clonedChart.style.color = rootComputed.color;
  if (
    rootComputed.backgroundColor &&
    rootComputed.backgroundColor !== "rgba(0, 0, 0, 0)"
  ) {
    clonedChart.style.backgroundColor = rootComputed.backgroundColor;
  }

  originalElements.forEach((original, index) => {
    const cloned = clonedElements[index] as HTMLElement;
    if (!cloned || !cloned.style) return;

    const computed = window.getComputedStyle(original as HTMLElement);

    if (computed.color) cloned.style.color = computed.color;
    if (
      computed.backgroundColor &&
      computed.backgroundColor !== "rgba(0, 0, 0, 0)"
    ) {
      cloned.style.backgroundColor = computed.backgroundColor;
    }
    if (computed.borderColor) cloned.style.borderColor = computed.borderColor;
    if (computed.fontSize) cloned.style.fontSize = computed.fontSize;
    if (computed.fontWeight) cloned.style.fontWeight = computed.fontWeight;
    if (computed.fontFamily) cloned.style.fontFamily = computed.fontFamily;
    if (computed.display) cloned.style.display = computed.display;
    if (computed.width) cloned.style.width = computed.width;
    if (computed.height) cloned.style.height = computed.height;
    if (computed.padding) cloned.style.padding = computed.padding;
    if (computed.margin) cloned.style.margin = computed.margin;

    cloned.style.backdropFilter = "none";
    (cloned.style as any).webkitBackdropFilter = "none";
  });

  tempContainer.appendChild(clonedChart);

  try {
    const canvas = await html2canvas(clonedChart, {
      backgroundColor: "#ffffff",
      scale: 2,
      logging: false,
    });

    document.body.removeChild(tempContainer);

    canvas.toBlob((blob) => {
      if (!blob) return;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    });
  } catch (error) {
    document.body.removeChild(tempContainer);
    throw error;
  }
}

export async function copyChartToClipboard(
  chartElement: HTMLElement,
): Promise<{ success: boolean; message: string }> {
  const html2canvas = (await import("html2canvas")).default;

  const tempContainer = document.createElement("div");
  tempContainer.style.position = "fixed";
  tempContainer.style.left = "-9999px";
  tempContainer.style.top = "0";
  tempContainer.style.backgroundColor = "#ffffff";
  tempContainer.style.padding = "20px";
  document.body.appendChild(tempContainer);

  const clonedChart = chartElement.cloneNode(true) as HTMLElement;
  const originalElements = chartElement.querySelectorAll("*");
  const clonedElements = clonedChart.querySelectorAll("*");

  const rootComputed = window.getComputedStyle(chartElement);
  if (rootComputed.color) clonedChart.style.color = rootComputed.color;
  if (
    rootComputed.backgroundColor &&
    rootComputed.backgroundColor !== "rgba(0, 0, 0, 0)"
  ) {
    clonedChart.style.backgroundColor = rootComputed.backgroundColor;
  }

  originalElements.forEach((original, index) => {
    const cloned = clonedElements[index] as HTMLElement;
    if (!cloned || !cloned.style) return;

    const computed = window.getComputedStyle(original as HTMLElement);

    if (computed.color) cloned.style.color = computed.color;
    if (
      computed.backgroundColor &&
      computed.backgroundColor !== "rgba(0, 0, 0, 0)"
    ) {
      cloned.style.backgroundColor = computed.backgroundColor;
    }
    if (computed.borderColor) cloned.style.borderColor = computed.borderColor;
    if (computed.fontSize) cloned.style.fontSize = computed.fontSize;
    if (computed.fontWeight) cloned.style.fontWeight = computed.fontWeight;
    if (computed.fontFamily) cloned.style.fontFamily = computed.fontFamily;
    if (computed.display) cloned.style.display = computed.display;
    if (computed.width) cloned.style.width = computed.width;
    if (computed.height) cloned.style.height = computed.height;
    if (computed.padding) cloned.style.padding = computed.padding;
    if (computed.margin) cloned.style.margin = computed.margin;

    cloned.style.backdropFilter = "none";
    (cloned.style as any).webkitBackdropFilter = "none";
  });

  tempContainer.appendChild(clonedChart);

  try {
    const canvas = await html2canvas(clonedChart, {
      backgroundColor: "#ffffff",
      scale: 2,
      logging: false,
    });

    document.body.removeChild(tempContainer);

    return new Promise<{ success: boolean; message: string }>((resolve) => {
      canvas.toBlob(async (blob) => {
        if (!blob) {
          resolve({ success: false, message: "Failed to create image" });
          return;
        }

        try {
          await navigator.clipboard.write([
            new ClipboardItem({
              "image/png": blob,
            }),
          ]);
          resolve({ success: true, message: "Chart copied to clipboard!" });
        } catch (err) {
          console.error("Failed to copy to clipboard:", err);
          resolve({
            success: false,
            message: "Failed to copy to clipboard. Try downloading instead.",
          });
        }
      });
    });
  } catch (error) {
    document.body.removeChild(tempContainer);
    throw error;
  }
}
