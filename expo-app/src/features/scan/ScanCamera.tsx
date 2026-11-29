import { CameraView, useCameraPermissions } from 'expo-camera';
import { StyleSheet } from 'react-native';

export type ScanCameraProps = {
  onScan: (value: string) => void;
  onReady: () => void;
  onError: (message: string) => void;
};

export function useScanPermission() {
  const [permission, requestPermission] = useCameraPermissions();
  return async () => permission?.granted || (await requestPermission()).granted;
}

export function ScanCamera({ onScan, onReady, onError }: ScanCameraProps) {
  return (
    <CameraView
      style={StyleSheet.absoluteFill}
      facing="back"
      autofocus="on"
      barcodeScannerSettings={{ barcodeTypes: ['ean13', 'code128', 'code39', 'qr'] }}
      onBarcodeScanned={({ data }) => onScan(data)}
      onCameraReady={onReady}
      onMountError={({ message }) => onError(message)}
    />
  );
}
