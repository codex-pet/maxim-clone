import { useState, useEffect, useRef } from "react";
import NetInfo from "@react-native-community/netinfo";

const LOW_SIGNAL_LATENCY_MS = 2000;
const HEALTH_CHECK_TIMEOUT_MS = 5000;
const HEALTH_CHECK_INTERVAL_MS = 10000;

export default function useNetworkStatus() {
  const [isConnected, setIsConnected] = useState(true);
  const [isLowSignal, setIsLowSignal] = useState(false);
  const [latencyMs, setLatencyMs] = useState(null);
  const [connectionType, setConnectionType] = useState("unknown");
  const netInfoLowSignalRef = useRef(false);
  const isConnectedRef = useRef(true);

  useEffect(() => {
    const evaluateNetInfo = (state) => {
      const connected =
        state.isConnected !== false && state.isInternetReachable !== false;
      isConnectedRef.current = connected;
      setIsConnected(connected);
      setConnectionType(state.type || "unknown");

      const cellularGen = state.details?.cellularGeneration;
      const wifiStrength = state.details?.strength;
      const weakCellular =
        state.type === "cellular" &&
        (cellularGen === "2g" || cellularGen === "3g");
      const weakWifi =
        state.type === "wifi" &&
        typeof wifiStrength === "number" &&
        wifiStrength > 0 &&
        wifiStrength < 30;

      netInfoLowSignalRef.current = Boolean(weakCellular || weakWifi);
      if (!connected) {
        setIsLowSignal(false);
      } else if (netInfoLowSignalRef.current) {
        setIsLowSignal(true);
      }
    };

    NetInfo.fetch().then(evaluateNetInfo).catch(() => {});
    const unsubscribe = NetInfo.addEventListener(evaluateNetInfo);

    return () => unsubscribe();
  }, []);

  // Periodic lightweight latency probe to detect slow/unstable signal
  useEffect(() => {
    const apiUrl = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/+$/, "");
    if (!apiUrl) return;

    let cancelled = false;

    const checkLatency = async () => {
      if (!isConnectedRef.current || cancelled) return;

      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        HEALTH_CHECK_TIMEOUT_MS
      );
      const start = Date.now();

      try {
        const res = await fetch(`${apiUrl}/api/health`, {
          method: "GET",
          signal: controller.signal,
        });
        const elapsed = Date.now() - start;
        if (cancelled) return;

        setLatencyMs(elapsed);
        if (!res.ok || elapsed >= LOW_SIGNAL_LATENCY_MS) {
          setIsLowSignal(true);
        } else {
          setIsLowSignal(netInfoLowSignalRef.current);
        }
      } catch (err) {
        if (cancelled) return;
        setLatencyMs(null);
        if (isConnectedRef.current) {
          setIsLowSignal(true);
        }
      } finally {
        clearTimeout(timeoutId);
      }
    };

    checkLatency();
    const interval = setInterval(checkLatency, HEALTH_CHECK_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const isPoorConnection = !isConnected || isLowSignal;
  const reason = !isConnected
    ? "offline"
    : isLowSignal
    ? "low_signal"
    : "good";

  return {
    isConnected,
    isLowSignal,
    isPoorConnection,
    latencyMs,
    connectionType,
    reason,
  };
}
