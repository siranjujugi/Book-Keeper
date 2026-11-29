import { useCallback, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { addBookToLibrary } from '@/lib/bookRepository';
import { fetchBookMetadataByIsbn } from '@/lib/isbnService';
import { BookMetadata, BookStatus } from '@/lib/types';
import { colors } from '@/theme/colors';
import { parseIsbn } from './isbn';
import { ScanCamera, useScanPermission } from './ScanCamera';

export function ScanScreen() {
  const ensurePermission = useScanPermission();
  const navigation = useNavigation();
  const scanLocked = useRef(true);
  const [isbn, setIsbn] = useState<string | null>(null);
  const [manualIsbn, setManualIsbn] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [status, setStatus] = useState('');
  const [metadata, setMetadata] = useState<BookMetadata | null>(null);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bookStatus, setBookStatus] = useState<BookStatus>('unread');
  const [locationLabel, setLocationLabel] = useState('');

  const stopCamera = useCallback(() => {
    scanLocked.current = true;
    setCameraActive(false);
    setCameraReady(false);
  }, []);

  useFocusEffect(useCallback(() => stopCamera, [stopCamera]));

  async function startCamera() {
    try {
      const granted = await ensurePermission();
      if (!navigation.isFocused()) return;
      if (!granted) {
        setStatus('Allow camera access in device settings or enter the ISBN below.');
        return;
      }

      setIsbn(null);
      setManualIsbn('');
      setMetadata(null);
      setStatus('Starting camera...');
      scanLocked.current = false;
      setCameraActive(true);
    } catch {
      setStatus('Could not open the camera. Try again or enter the ISBN below.');
    }
  }

  const selectIsbn = useCallback((value: string, message: string) => {
    stopCamera();
    setIsbn(value);
    setManualIsbn(value);
    setMetadata(null);
    setBookStatus('unread');
    setLocationLabel('');
    setStatus(message);
  }, [stopCamera]);

  const handleBarcodeScanned = useCallback((value: string) => {
    if (scanLocked.current) return;
    const parsed = parseIsbn(value);
    if (parsed) {
      selectIsbn(parsed, 'ISBN detected.');
    } else {
      setStatus('That code does not contain a valid ISBN. Try the long barcode on the back cover.');
    }
  }, [selectIsbn]);

  const handleCameraReady = useCallback(() => {
    if (scanLocked.current) return;
    setCameraReady(true);
    setStatus('Looking for an ISBN...');
  }, []);

  const handleCameraError = useCallback((message: string) => {
    if (scanLocked.current) return;
    stopCamera();
    setStatus(message);
  }, [stopCamera]);

  function useManualIsbn() {
    const parsed = parseIsbn(manualIsbn);
    if (parsed) selectIsbn(parsed, 'ISBN accepted.');
    else setStatus('Enter a valid ISBN-10 or ISBN-13.');
  }

  async function fetchDetails() {
    if (!isbn) return;
    setFetching(true);
    setStatus('Fetching book details from ISBN...');
    try {
      const details = await fetchBookMetadataByIsbn(isbn);
      setMetadata(details);
      setStatus('Book details found. Review and save to your library.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not fetch book details.');
    } finally {
      setFetching(false);
    }
  }

  async function saveBook() {
    if (!metadata) return;
    setSaving(true);
    setStatus('Saving book to your library...');
    try {
      await addBookToLibrary(metadata, { status: bookStatus, location_label: locationLabel });
      setStatus('Book added to your library.');
      router.replace('/(tabs)');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save book.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen style={styles.content}>
      <Section title="Scan a book">
        {cameraActive ? (
          <View style={styles.camera}>
            <ScanCamera onScan={handleBarcodeScanned} onReady={handleCameraReady} onError={handleCameraError} />
            <View pointerEvents="none" style={styles.scanOverlay}>
              <Text style={styles.scanTitle}>{cameraReady ? 'Align the ISBN barcode' : 'Starting camera...'}</Text>
              <View style={styles.scanFrame} />
            </View>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          disabled={fetching || saving}
          style={[styles.secondaryButton, styles.cameraButton, (fetching || saving) && styles.disabled]}
          onPress={cameraActive ? () => { stopCamera(); setStatus('Camera stopped.'); } : startCamera}
        >
          <Ionicons name={cameraActive ? 'stop-circle-outline' : 'camera-outline'} color={colors.accent} size={20} />
          <Text style={styles.secondaryButtonText}>{cameraActive ? 'Stop camera' : isbn ? 'Scan another' : 'Start camera'}</Text>
        </Pressable>
        {status ? <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text> : null}
        {isbn ? <Text style={styles.isbn}>{isbn}</Text> : null}
        <View style={styles.manualRow}>
          <TextInput
            value={manualIsbn}
            onChangeText={setManualIsbn}
            accessibilityLabel="ISBN"
            placeholder="Enter ISBN manually"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!fetching && !saving}
            onSubmitEditing={useManualIsbn}
            style={styles.manualInput}
          />
          <Pressable
            accessibilityRole="button"
            disabled={fetching || saving || !manualIsbn.trim()}
            style={[styles.secondaryButton, (fetching || saving || !manualIsbn.trim()) && styles.disabled]}
            onPress={useManualIsbn}
          >
            <Text style={styles.secondaryButtonText}>Use</Text>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" style={[styles.primaryButton, (!isbn || fetching || saving) && styles.disabled]} disabled={!isbn || fetching || saving} onPress={fetchDetails}>
          <Ionicons name="cloud-download-outline" color={colors.surface} size={18} />
          <Text style={styles.primaryButtonText}>{fetching ? 'Fetching...' : 'Fetch Book Details'}</Text>
        </Pressable>
        {metadata ? (
          <View style={styles.reviewCard}>
            <View style={styles.reviewHeader}>
              <View style={styles.cover}>
                {metadata.cover_url ? <Image source={{ uri: metadata.cover_url }} style={styles.coverImage} /> : <Ionicons name="book-outline" color={colors.accent} size={28} />}
              </View>
              <View style={styles.reviewText}>
                <Text style={styles.bookTitle}>{metadata.title}</Text>
                {metadata.subtitle ? <Text style={styles.bookSubtitle}>{metadata.subtitle}</Text> : null}
                <Text style={styles.bookMeta}>{metadata.authors.join(', ') || 'Unknown author'}</Text>
                <Text style={styles.bookMeta}>{[metadata.publisher, metadata.published_year, metadata.language].filter(Boolean).join(' · ')}</Text>
              </View>
            </View>
            {metadata.description ? <Text numberOfLines={4} style={styles.description}>{metadata.description}</Text> : null}
            <View style={styles.statusChoice}>
              <Pressable style={[styles.choice, bookStatus === 'unread' && styles.choiceActive]} onPress={() => setBookStatus('unread')}>
                <Text style={[styles.choiceText, bookStatus === 'unread' && styles.choiceTextActive]}>Not reading now</Text>
              </Pressable>
              <Pressable style={[styles.choice, bookStatus === 'reading' && styles.choiceActive]} onPress={() => setBookStatus('reading')}>
                <Text style={[styles.choiceText, bookStatus === 'reading' && styles.choiceTextActive]}>Currently reading</Text>
              </Pressable>
            </View>
            <TextInput
              value={locationLabel}
              onChangeText={setLocationLabel}
              placeholder="Shelf/location, optional"
              placeholderTextColor={colors.muted}
              style={styles.manualInput}
            />
            <Pressable style={[styles.primaryButton, saving && styles.disabled]} disabled={saving} onPress={saveBook}>
              <Ionicons name="add-circle-outline" color={colors.surface} size={18} />
              <Text style={styles.primaryButtonText}>{saving ? 'Saving...' : 'Add to Library'}</Text>
            </Pressable>
          </View>
        ) : null}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 760
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.accent,
    borderRadius: 8,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 13
  },
  primaryButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '900'
  },
  camera: {
    aspectRatio: 16 / 9,
    backgroundColor: colors.ink,
    borderRadius: 8,
    maxHeight: 360,
    minHeight: 180,
    overflow: 'hidden',
    width: '100%'
  },
  scanOverlay: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 12
  },
  scanTitle: {
    backgroundColor: 'rgba(31, 41, 51, 0.74)',
    borderRadius: 8,
    color: colors.surface,
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 18,
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  scanFrame: {
    borderColor: colors.surface,
    borderRadius: 8,
    borderWidth: 3,
    height: 76,
    maxWidth: 320,
    width: '90%'
  },
  isbn: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '900'
  },
  status: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20
  },
  manualRow: {
    flexDirection: 'row',
    gap: 8
  },
  manualInput: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    color: colors.ink,
    flex: 1,
    fontSize: 15,
    minWidth: 0,
    minHeight: 46,
    paddingHorizontal: 12
  },
  secondaryButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 16
  },
  secondaryButtonText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '900'
  },
  cameraButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    minHeight: 44
  },
  disabled: {
    opacity: 0.5
  },
  reviewCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 12
  },
  reviewHeader: {
    flexDirection: 'row',
    gap: 12
  },
  cover: {
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderRadius: 6,
    height: 88,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 60
  },
  coverImage: {
    height: '100%',
    width: '100%'
  },
  reviewText: {
    flex: 1,
    gap: 4
  },
  bookTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '900'
  },
  bookSubtitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700'
  },
  bookMeta: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700'
  },
  description: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19
  },
  statusChoice: {
    flexDirection: 'row',
    gap: 8
  },
  choice: {
    alignItems: 'center',
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 10
  },
  choiceActive: {
    backgroundColor: '#edf7f4',
    borderColor: colors.accent
  },
  choiceText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '900',
    textAlign: 'center'
  },
  choiceTextActive: {
    color: colors.accentDark
  }
});
