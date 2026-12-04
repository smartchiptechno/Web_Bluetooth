let scalePort = null;
let scaleReader = null;
let readTask = null;
let disconnectRequested = false;

export const isSerialScaleSupported = () =>
  typeof navigator !== "undefined" &&
  "serial" in navigator &&
  typeof navigator.serial.requestPort === "function";

export const connectSerialScale = async (
  onWeight,
  onError,
  baudRate = 9600
) => {
  if (!isSerialScaleSupported()) {
    throw new Error(
      "Scale connection requires Chrome or Edge with Web Serial support."
    );
  }

  if (scalePort) {
    throw new Error("A weighing scale is already connected.");
  }

  const port = await navigator.serial.requestPort();
  await port.open({
    baudRate,
    dataBits: 8,
    stopBits: 1,
    parity: "none",
  });

  scalePort = port;
  disconnectRequested = false;
  const reader = port.readable.getReader();
  scaleReader = reader;

  readTask = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;
        const weightPattern = /[+-]?\d+\.\d+/g;
        let match;
        let consumedLength = 0;

        while ((match = weightPattern.exec(buffer)) !== null) {
          const weight = Number(match[0]);
          if (Number.isFinite(weight) && weight >= 0 && weight <= 999.99) {
            onWeight(weight.toFixed(2));
          }
          consumedLength = weightPattern.lastIndex;
        }

        if (consumedLength > 0) {
          buffer = buffer.slice(consumedLength);
        } else if (buffer.length > 128) {
          buffer = buffer.slice(-64);
        }
      }
    } catch (error) {
      if (!disconnectRequested) onError(error);
    } finally {
      reader.releaseLock();
      if (scaleReader === reader) scaleReader = null;

      if (!disconnectRequested && scalePort === port) {
        scalePort = null;
        try {
          await port.close();
        } catch (error) {
          onError(error);
        }
      }
    }
  })();
};

export const disconnectSerialScale = async () => {
  const port = scalePort;
  if (!port) return;

  disconnectRequested = true;
  try {
    if (scaleReader) await scaleReader.cancel();
    if (readTask) await readTask;
    await port.close();
  } finally {
    scaleReader = null;
    readTask = null;
    scalePort = null;
  }
};

export const sendScaleCommand = async (command) => {
  if (!scalePort?.writable) {
    throw new Error("Connect the weighing scale before sending a command.");
  }

  if (!/^[a-z]$/i.test(command)) {
    throw new Error("The tare command must be a single letter.");
  }

  const writer = scalePort.writable.getWriter();
  try {
    await writer.write(new TextEncoder().encode(command));
  } finally {
    writer.releaseLock();
  }
};
