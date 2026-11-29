import { useEffect, useRef } from 'react';
import type { IScannerControls } from '@zxing/browser';
import type { ScanCameraProps } from './ScanCamera';

export function useScanPermission() {
  // The browser prompts when getUserMedia starts the actual stream.
  return () => true;
}

function cameraErrorMessage(error: unknown) {
  switch (error instanceof Error ? error.name : undefined) {
    case 'NotAllowedError':
      return 'Camera access was blocked. Allow access in your browser or enter the ISBN below.';
    case 'NotFoundError':
      return 'No camera was found. Enter the ISBN below.';
    case 'NotReadableError':
      return 'The camera is unavailable. Close other apps using it and try again.';
    default:
      return 'Could not start the scanner. Try again or enter the ISBN below.';
  }
}

export function ScanCamera({ onScan, onReady, onError }: ScanCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let stopped = false;
    let stream: MediaStream | undefined;
    let controls: IScannerControls | undefined;

    const stopStream = () => {
      stream?.getTracks().forEach((track) => track.stop());
      if (video.srcObject === stream) video.srcObject = null;
    };

    async function start(video: HTMLVideoElement) {
      if (!navigator.mediaDevices?.getUserMedia) {
        onError('Camera access requires HTTPS or localhost and a supported browser.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
        if (stopped) {
          stopStream();
          return;
        }

        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'), import('@zxing/library')
        ]);
        if (stopped) return;

        video.srcObject = stream;
        await video.play();
        if (stopped) return;

        const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13, BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39
        ]]]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 180 });
        onReady();
        controls = reader.scan(video, (result) => {
          if (!stopped && result) onScan(result.getText());
        }, (error) => {
          if (!stopped && error) onError(cameraErrorMessage(error));
        });
      } catch (error) {
        stopStream();
        if (!stopped) onError(cameraErrorMessage(error));
      }
    }

    void start(video);
    return () => {
      stopped = true;
      controls?.stop();
      stopStream();
    };
  }, [onError, onReady, onScan]);

  return (
    <video
      ref={videoRef}
      autoPlay
      muted
      playsInline
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
    />
  );
}
