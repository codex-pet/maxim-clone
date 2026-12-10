import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator,
  Alert, Linking, Image, ScrollView, Animated, PanResponder, Dimensions
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import LeafletMap from '../../components/LeafletMap';
import { COLORS } from '../../constants/colors';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../config/socket';

export default function DriverActiveTripScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { tripId } = route.params || {};

  const [trip, setTrip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const [passengerPhone, setPassengerPhone] = useState('Fetching...');
  const [passengerPhoto, setPassengerPhoto] = useState(null);
  const [driverLocation, setDriverLocation] = useState(null);
  const handledCancellationRef = useRef(false);
  const pollIntervalRef = useRef(null);
  const lastLocationPostRef = useRef(0);

  // Draggable bottom sheet state for full-map navigation view
  const screenHeight = Dimensions.get('window').height;
  const EXPANDED_HEIGHT = Math.round(screenHeight * 0.56);
  const COLLAPSED_HEIGHT = 96 + insets.bottom;
  const MAX_TRANSLATE_Y = Math.max(EXPANDED_HEIGHT - COLLAPSED_HEIGHT, 160);

  const [isSheetCollapsed, setIsSheetCollapsed] = useState(false);
  const translateY = useRef(new Animated.Value(0)).current;
  const sheetOffsetRef = useRef(0);

  const animateSheet = (collapse) => {
    const target = collapse ? MAX_TRANSLATE_Y : 0;
    sheetOffsetRef.current = target;
    setIsSheetCollapsed(collapse);
    Animated.spring(translateY, {
      toValue: target,
      useNativeDriver: true,
      damping: 22,
      stiffness: 200,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gestureState) =>
        Math.abs(gestureState.dy) > 8 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onPanResponderMove: (_, gestureState) => {
        const nextY = Math.max(0, Math.min(MAX_TRANSLATE_Y, sheetOffsetRef.current + gestureState.dy));
        translateY.setValue(nextY);
      },
      onPanResponderRelease: (_, gestureState) => {
        const currentY = sheetOffsetRef.current + gestureState.dy;
        const shouldCollapse =
          gestureState.vy > 0.5 ||
          (gestureState.vy >= -0.5 && currentY > MAX_TRANSLATE_Y * 0.45);
        animateSheet(shouldCollapse);
      },
    })
  ).current;

  const stopPolling = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  };

  const handlePassengerCancellation = (message = 'The passenger has cancelled this booking.') => {
    if (handledCancellationRef.current) return;
    handledCancellationRef.current = true;
    stopPolling();
    navigation.navigate('DriverTabs', {
      screen: 'DriverHome',
      params: { cancelledTripId: tripId }
    });
    Alert.alert('Booking Cancelled', message);
  };

  // HELPER: Cleans up any messy leftover text from SMS parsing
  const cleanDisplayString = (str) => {
    if (!str) return 'Not set';
    // Remove everything after known labels just in case backend parsing had leftovers
    let cleaned = str.split(/Pickup:|Dest:|Contact:|Type:|PGPS:|DGPS:/i)[0].trim();
    return cleaned;
  };

  useEffect(() => {
    if (!tripId) {
      Alert.alert("Error", "No Trip ID provided.");
      navigation.goBack();
      return;
    }

    fetchTrip();
    pollIntervalRef.current = setInterval(fetchTrip, 2000);

    const socket = getSocket();
    let cleanupSocket = null;
    if (socket) {
      socket.emit('joinTrip', tripId);

      const onTripEvent = (payload) => {
        if (!payload || String(payload.tripId) !== String(tripId)) return;
        const nextStatus = payload.status || payload.trip?.tripStatus;
        if (payload.trip) setTrip(payload.trip);
        if (nextStatus === 'Cancelled') {
          handlePassengerCancellation();
        }
      };

      socket.on('tripCancelled', onTripEvent);
      socket.on('tripStatusUpdated', onTripEvent);

      cleanupSocket = () => {
        socket.emit('leaveTrip', tripId);
        socket.off('tripCancelled', onTripEvent);
        socket.off('tripStatusUpdated', onTripEvent);
      };
    }

    return () => {
      stopPolling();
      if (cleanupSocket) cleanupSocket();
    };
  }, [tripId]);

  // Stream real-time driver GPS location to backend & passenger map
  useEffect(() => {
    if (!tripId) return;

    let locationSub = null;
    let isMounted = true;
    const driverId = user?._id || user?.id || null;

    const pushLocation = (coords) => {
      if (!isMounted || handledCancellationRef.current || !coords) return;
      const { latitude, longitude } = coords;
      if (typeof latitude !== 'number' || typeof longitude !== 'number') return;

      setDriverLocation({ lat: latitude, lng: longitude });

      const socket = getSocket();
      if (socket) {
        socket.emit('driverLocationUpdate', {
          tripId,
          driverId,
          latitude,
          longitude,
        });
      }

      const now = Date.now();
      if (now - lastLocationPostRef.current >= 3000) {
        lastLocationPostRef.current = now;
        fetch(`${process.env.EXPO_PUBLIC_API_URL}/api/trips/${tripId}/driver-location`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ latitude, longitude, driverId }),
        }).catch(() => {});
      }
    };

    const startTracking = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || !isMounted) return;

        // Send initial position immediately
        try {
          const initial = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          if (initial?.coords) pushLocation(initial.coords);
        } catch (e) {}

        locationSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 3000,
            distanceInterval: 5,
          },
          (loc) => {
            if (loc?.coords) pushLocation(loc.coords);
          }
        );
      } catch (err) {
        console.warn('Driver live location tracking error:', err?.message || err);
      }
    };

    startTracking();

    return () => {
      isMounted = false;
      if (locationSub) {
        locationSub.remove();
      }
    };
  }, [tripId, user?._id, user?.id]);

  // Handle Phone and Photo Resolution
  useEffect(() => {
    if (!trip) return;

    if (trip.bookingMethod === 'SMS_LITE_MODE') {
      // SMS users: Use the phone number saved directly in the trip object
      const rawPhone = trip.passengerPhone || 'Not Set';
      setPassengerPhone(rawPhone.trim());
      setPassengerPhoto(null); // SMS users don't have profile photos
    } else {
      // App users: Check nested passengerId object
      const pObj = trip.passengerId;
      if (pObj && typeof pObj === 'object' && pObj.phoneNumber) {
        setPassengerPhone(pObj.phoneNumber);
        setPassengerPhoto(pObj.profilePhoto || null);
      } else {
        // Fallback: If passengerId is just a string ID, fetch the user profile
        const pId = typeof pObj === 'string' ? pObj : pObj?._id;
        if (pId) {
          fetch(`${process.env.EXPO_PUBLIC_API_URL}/api/users/${pId}`)
            .then(res => res.json())
            .then(data => {
              const pData = data?.user || data;
              setPassengerPhone(pData?.phoneNumber || 'Not Set');
              setPassengerPhoto(pData?.profilePhoto || null);
            })
            .catch(() => setPassengerPhone('Unavailable'));
        }
      }
    }
  }, [trip]);

  const fetchTrip = async () => {
    if (handledCancellationRef.current) return;
    try {
      const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL}/api/trips/${tripId}`);
      const data = await response.json();
      if (data.success && data.trip) {
        setTrip(data.trip);
        if (data.trip.tripStatus === 'Cancelled') {
          handlePassengerCancellation();
        }
      } else if (loading) {
        Alert.alert("Error", "Could not find trip details.");
      }
    } catch (error) {
      console.error('Fetch error:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (newStatus) => {
    if (handledCancellationRef.current) return;
    setUpdating(true);
    try {
      const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL}/api/trips/${tripId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await response.json();
      if (data.success) {
        setTrip(data.trip);
        if (newStatus === 'Completed') {
          stopPolling();
          Alert.alert("Success", "Trip completed!");
          navigation.navigate('DriverTabs', {
            screen: 'DriverHome',
            params: { completedTripId: tripId, keepOnline: true }
          });
        }
      } else if (data.cancelled || response.status === 409) {
        handlePassengerCancellation(data.message);
      } else {
        Alert.alert('Error', data.message || 'Failed to update status.');
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to update status.');
    } finally {
      setUpdating(false);
    }
  };

  const handleCall = () => {
    if (!passengerPhone || passengerPhone === 'Fetching...' || passengerPhone === 'Not Set') {
      Alert.alert("Error", "Phone number not available.");
      return;
    }
    const cleanPhone = passengerPhone.replace(/[^\d+]/g, '');
    Linking.openURL(`tel:${cleanPhone}`);
  };

  if (loading) {
    return (
      <View style={styles.centered}><ActivityIndicator size="large" color={COLORS.primary} /></View>
    );
  }

  const isSms = trip?.bookingMethod === 'SMS_LITE_MODE';
  const displayPassengerName = cleanDisplayString(trip?.passengerName || trip?.passengerId?.name || 'Passenger');

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.background }}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={24} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Active Trip</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Full-Screen Map Section */}
      <View style={styles.mapContainer}>
        {trip && (
          <LeafletMap
            fullScreen
            pickup={{ lat: trip.pickupLocation.latitude, lng: trip.pickupLocation.longitude }}
            destination={{ lat: trip.dropoffLocation.latitude, lng: trip.dropoffLocation.longitude }}
            driverLocation={driverLocation}
          />
        )}
      </View>

      {/* Slide-Down Passenger Details Sheet */}
      <Animated.View
        style={[
          styles.content,
          {
            height: EXPANDED_HEIGHT,
            paddingBottom: Math.max(insets.bottom, 16),
            transform: [{ translateY }],
          },
        ]}
      >
        {/* Drag Handle + Tap Toggle */}
        <View {...panResponder.panHandlers}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => animateSheet(!isSheetCollapsed)}
            style={styles.dragHandleArea}
          >
            <View style={styles.dragPill} />
            <View style={styles.sheetToggleRow}>
              <Text style={styles.sheetToggleText}>
                {isSheetCollapsed
                  ? `${displayPassengerName} • ${trip?.tripStatus || 'Active'} (Tap or slide up)`
                  : 'Slide down for full map'}
              </Text>
              <Ionicons
                name={isSheetCollapsed ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={COLORS.textSecondary}
              />
            </View>
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>

          {/* Passenger Profile Row */}
          <View style={styles.passengerHeader}>
            <View style={styles.avatar}>
              {passengerPhoto ? (
                <Image source={{ uri: passengerPhoto }} style={styles.avatarImg} />
              ) : (
                <Ionicons name="person" size={24} color="#FFF" />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.passengerName} numberOfLines={1}>{displayPassengerName}</Text>
                {isSms && <View style={styles.liteBadge}><Text style={styles.liteBadgeText}>LITE</Text></View>}
              </View>
              <Text style={styles.passengerLabel}>{isSms ? 'SMS Offline Booking' : 'App User'}</Text>
            </View>
            <TouchableOpacity style={styles.callBtn} onPress={handleCall}>
              <Ionicons name="call" size={22} color={COLORS.primaryGreen} />
            </TouchableOpacity>
          </View>

          {/* Contact Display Box */}
          <View style={styles.infoBox}>
            <Ionicons name="phone-portrait-outline" size={18} color={COLORS.primary} />
            <View>
              <Text style={styles.infoLabel}>CONTACT NUMBER</Text>
              <Text style={styles.infoValue}>{passengerPhone}</Text>
            </View>
          </View>

          {/* Distance and Fare Stats */}
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>DISTANCE</Text>
              <Text style={styles.statValue}>{trip?.distance?.toFixed(1) || '0.0'} km</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>EST. FARE</Text>
              <Text style={[styles.statValue, { color: COLORS.primaryGreen }]}>₱{trip?.estimatedFare}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>METHOD</Text>
              <Text style={styles.statValue}>CASH</Text>
            </View>
          </View>

          {/* Cleaned Address Card */}
          <View style={styles.addressCard}>
            <View style={styles.locRow}>
              <View style={[styles.dot, { backgroundColor: COLORS.primaryGreen }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.locHeader}>PICKUP</Text>
                <Text style={styles.locText} numberOfLines={2}>{cleanDisplayString(trip?.pickupLocation?.address)}</Text>
              </View>
            </View>
            <View style={styles.line} />
            <View style={styles.locRow}>
              <View style={[styles.dot, { backgroundColor: COLORS.danger }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.locHeader}>DESTINATION</Text>
                <Text style={styles.locText} numberOfLines={2}>{cleanDisplayString(trip?.dropoffLocation?.address)}</Text>
              </View>
            </View>
          </View>

          {/* Action Buttons based on Status */}
          <View style={styles.actions}>
            {trip?.tripStatus === 'Accepted' && (
              <TouchableOpacity style={[styles.btn, { backgroundColor: COLORS.primary }]} onPress={() => updateStatus('Arriving')} disabled={updating}>
                {updating ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>I Have Arrived</Text>}
              </TouchableOpacity>
            )}

            {trip?.tripStatus === 'Arriving' && (
              <TouchableOpacity style={[styles.btn, { backgroundColor: COLORS.cta }]} onPress={() => updateStatus('In Progress')} disabled={updating}>
                {updating ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Start Ride</Text>}
              </TouchableOpacity>
            )}

            {trip?.tripStatus === 'In Progress' && (
              <TouchableOpacity style={[styles.btn, { backgroundColor: COLORS.primaryGreen }]} onPress={() => updateStatus('Completed')} disabled={updating}>
                {updating ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Complete Trip</Text>}
              </TouchableOpacity>
            )}
          </View>

        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { backgroundColor: COLORS.primary, paddingBottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16 },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  backBtn: { width: 40, height: 40, justifyContent: 'center' },
  mapContainer: { flex: 1 },
  content: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.background,
    paddingHorizontal: 20,
    paddingTop: 8,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    elevation: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.14,
    shadowRadius: 8
  },
  dragHandleArea: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 12,
  },
  dragPill: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#D1D5DB',
    marginBottom: 8,
  },
  sheetToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  sheetToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  passengerHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  avatarImg: { width: '100%', height: '100%' },
  passengerName: { fontSize: 18, fontWeight: 'bold', color: COLORS.text, maxWidth: '65%' },
  passengerLabel: { fontSize: 11, color: COLORS.textSecondary },
  liteBadge: { backgroundColor: '#E3F2FD', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  liteBadgeText: { fontSize: 10, color: '#1976D2', fontWeight: 'bold' },
  callBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#E8F5E9', justifyContent: 'center', alignItems: 'center' },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F5F5F5', padding: 12, borderRadius: 12, marginBottom: 15 },
  infoLabel: { fontSize: 9, color: COLORS.textSecondary, fontWeight: 'bold' },
  infoValue: { fontSize: 15, fontWeight: 'bold', color: COLORS.text },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  stat: { alignItems: 'center', flex: 1 },
  statLabel: { fontSize: 10, color: COLORS.textSecondary, marginBottom: 4 },
  statValue: { fontSize: 16, fontWeight: 'bold', color: COLORS.text },
  addressCard: { backgroundColor: '#FFF', padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#F0F0F0' },
  locRow: { flexDirection: 'row', gap: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 14 },
  locHeader: { fontSize: 9, color: COLORS.textSecondary, fontWeight: 'bold' },
  locText: { fontSize: 13, color: COLORS.text, fontWeight: '500' },
  line: { width: 1, height: 20, backgroundColor: '#EEE', marginLeft: 3.5, marginVertical: 2 },
  actions: { marginTop: 20 },
  btn: { paddingVertical: 16, borderRadius: 12, alignItems: 'center', elevation: 2 },
  btnText: { color: '#FFF', fontSize: 16, fontWeight: 'bold' }
});