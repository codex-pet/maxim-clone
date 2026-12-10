import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StatusBar
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../../constants/colors';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../config/socket';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

const formatTimestamp = (isoString) => {
  if (!isoString) return null;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} • ${parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

const formatVehicle = (vehicleInfo) => {
  if (!vehicleInfo) return null;
  const desc = [vehicleInfo.color, vehicleInfo.model].filter(Boolean).join(' ').trim();
  const plate = vehicleInfo.plateNumber?.trim();
  if (desc && plate) return `${desc} • ${plate}`;
  return desc || plate || null;
};

export default function TripHistoryScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('All');

  const userId = user?._id || user?.id;
  const resolvedRole = (route?.params?.role || user?.activeRole || user?.role || 'PASSENGER').toUpperCase();
  const isDriver = resolvedRole === 'DRIVER';

  const fetchHistory = useCallback(async () => {
    if (!userId) {
      setHistory([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const endpoint = isDriver
        ? `${API_URL}/api/trips/driver-history/${userId}`
        : `${API_URL}/api/trips/passenger-history/${userId}`;

      const response = await fetch(endpoint);
      const data = await response.json();
      if (data.success && Array.isArray(data.history)) {
        setHistory(data.history);
      }
    } catch (error) {
      console.error('Error fetching trip history:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId, isDriver]);

  useFocusEffect(
    useCallback(() => {
      fetchHistory();
    }, [fetchHistory])
  );

  // Keep trip history synchronized in real time when trips complete or cancel
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleSync = (payload) => {
      const status = payload?.status || payload?.trip?.tripStatus;
      if (status === 'Completed' || status === 'Cancelled') {
        fetchHistory();
      }
    };

    socket.on('tripStatusUpdated', handleSync);
    socket.on('tripCancelled', handleSync);

    return () => {
      socket.off('tripStatusUpdated', handleSync);
      socket.off('tripCancelled', handleSync);
    };
  }, [fetchHistory]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchHistory();
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'Completed': return COLORS.primaryGreen;
      case 'Cancelled': return COLORS.danger;
      default: return COLORS.primary;
    }
  };

  const filteredHistory = filter === 'All'
    ? history
    : history.filter((item) => item.status === filter);

  const renderTripItem = ({ item }) => {
    const statusColor = getStatusColor(item.status);
    const bookedAt = formatTimestamp(item.createdAt) || item.date || 'N/A';
    const acceptedAt = formatTimestamp(item.acceptedAt);
    const completedAt = formatTimestamp(item.completedAt);
    const cancelledAt = formatTimestamp(item.cancelledAt);
    const vehicleText = formatVehicle(item.driver?.vehicleInfo || item.vehicleInfo);
    const passengerName = item.passenger?.name || 'Passenger';
    const passengerPhone = item.passenger?.phone || 'Not provided';
    const driverName = item.driver?.name || (item.driverName && item.driverName !== 'Searching...' ? item.driverName : 'No driver assigned');
    const driverPhone = item.driver?.phone || 'Not available';
    const distanceText = `${Number(item.distance || 0).toFixed(1)} km`;
    const cancelledByLabel = item.cancelledBy
      ? `Cancelled by ${item.cancelledBy.charAt(0).toUpperCase()}${item.cancelledBy.slice(1)}`
      : null;

    return (
      <View style={styles.tripCard}>
        {/* TOP ROW: STATUS & RIDE TYPE BADGES */}
        <View style={styles.cardHeader}>
          <View style={styles.badgeRow}>
            <View style={[styles.statusBadge, { backgroundColor: statusColor + '1A' }]}>
              <Ionicons
                name={item.status === 'Completed' ? 'checkmark-circle' : 'close-circle'}
                size={13}
                color={statusColor}
              />
              <Text style={[styles.statusText, { color: statusColor }]}>{item.status}</Text>
            </View>

            <View style={[
              styles.typeBadge,
              item.rideType === 'Ladies-Only' && { backgroundColor: '#FCE4EC' }
            ]}>
              <Text style={[
                styles.typeBadgeText,
                item.rideType === 'Ladies-Only' && { color: COLORS.ladiesOnly }
              ]}>
                {item.rideType || 'Standard'}
              </Text>
            </View>

            {item.bookingMethod === 'SMS_LITE_MODE' && (
              <View style={styles.liteBadge}>
                <Text style={styles.liteBadgeText}>LITE</Text>
              </View>
            )}
          </View>

          <Text style={styles.fareText}>{item.fare}</Text>
        </View>

        {item.status === 'Cancelled' && cancelledByLabel && (
          <Text style={styles.cancelledByText}>{cancelledByLabel}</Text>
        )}

        <View style={styles.divider} />

        {/* ROUTE DETAILS */}
        <View style={styles.locationRow}>
          <View style={styles.dotLine}>
            <View style={[styles.dot, { backgroundColor: COLORS.primaryGreen }]} />
            <View style={styles.line} />
            <View style={[styles.dot, { backgroundColor: COLORS.danger }]} />
          </View>
          <View style={styles.addressContainer}>
            <Text style={styles.addressLabel}>Pickup</Text>
            <Text style={styles.addressText} numberOfLines={2}>{item.from}</Text>
            <View style={{ height: 10 }} />
            <Text style={styles.addressLabel}>Drop-off</Text>
            <Text style={styles.addressText} numberOfLines={2}>{item.to}</Text>
          </View>
        </View>

        {/* TRIP METRICS */}
        <View style={styles.metricsRow}>
          <View style={styles.metricItem}>
            <Ionicons name="navigate-outline" size={14} color={COLORS.textSecondary} />
            <Text style={styles.metricText}>{distanceText}</Text>
          </View>
          <View style={styles.metricItem}>
            <Ionicons name="card-outline" size={14} color={COLORS.textSecondary} />
            <Text style={styles.metricText}>{(item.paymentMethod || 'CASH').toUpperCase()}</Text>
          </View>
          <View style={styles.metricItem}>
            <Ionicons name="receipt-outline" size={14} color={COLORS.textSecondary} />
            <Text style={styles.metricText}>#{String(item.id).slice(-6).toUpperCase()}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        {/* PASSENGER & DRIVER DETAILS */}
        <View style={styles.peopleSection}>
          <View style={styles.personRow}>
            <View style={styles.personIcon}>
              <Ionicons name="person-outline" size={16} color={COLORS.primary} />
            </View>
            <View style={styles.personInfo}>
              <Text style={styles.personRole}>PASSENGER</Text>
              <Text style={styles.personName}>{passengerName}</Text>
              <Text style={styles.personSub}>{passengerPhone}</Text>
            </View>
          </View>

          <View style={styles.personRow}>
            <View style={[styles.personIcon, { backgroundColor: '#E8F5E9' }]}>
              <Ionicons name="car-outline" size={16} color={COLORS.primaryGreen} />
            </View>
            <View style={styles.personInfo}>
              <Text style={styles.personRole}>DRIVER</Text>
              <Text style={styles.personName}>{driverName}</Text>
              {item.driver ? (
                <>
                  <Text style={styles.personSub}>{driverPhone}</Text>
                  {vehicleText && <Text style={styles.vehicleText}>{vehicleText}</Text>}
                </>
              ) : (
                <Text style={styles.personSub}>Cancelled before driver assignment</Text>
              )}
            </View>
          </View>
        </View>

        <View style={styles.divider} />

        {/* TIMESTAMPS */}
        <View style={styles.timestampsSection}>
          <View style={styles.timestampRow}>
            <Text style={styles.timestampLabel}>Booked:</Text>
            <Text style={styles.timestampValue}>{bookedAt}</Text>
          </View>
          {acceptedAt && (
            <View style={styles.timestampRow}>
              <Text style={styles.timestampLabel}>Accepted:</Text>
              <Text style={styles.timestampValue}>{acceptedAt}</Text>
            </View>
          )}
          {item.status === 'Completed' && completedAt && (
            <View style={styles.timestampRow}>
              <Text style={[styles.timestampLabel, { color: COLORS.primaryGreen }]}>Completed:</Text>
              <Text style={styles.timestampValue}>{completedAt}</Text>
            </View>
          )}
          {item.status === 'Cancelled' && cancelledAt && (
            <View style={styles.timestampRow}>
              <Text style={[styles.timestampLabel, { color: COLORS.danger }]}>Cancelled:</Text>
              <Text style={styles.timestampValue}>{cancelledAt}</Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Trip History</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* FILTER TABS */}
      <View style={styles.filterRow}>
        {['All', 'Completed', 'Cancelled'].map((tab) => {
          const active = filter === tab;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.filterTab, active && styles.filterTabActive]}
              onPress={() => setFilter(tab)}
            >
              <Text style={[styles.filterTabText, active && styles.filterTabTextActive]}>
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {filteredHistory.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="car-outline" size={80} color={COLORS.border} />
          <Text style={styles.emptyText}>
            {filter === 'All' ? 'No completed or cancelled trips yet.' : `No ${filter.toLowerCase()} trips found.`}
          </Text>
          {filter === 'All' && (
            <TouchableOpacity
              style={styles.bookNowButton}
              onPress={() =>
                isDriver
                  ? navigation.navigate('DriverTabs', { screen: 'DriverHome' })
                  : navigation.navigate('MainTabs', { screen: 'Book' })
              }
            >
              <Text style={styles.bookNowText}>
                {isDriver ? 'Back to Dashboard' : 'Book your first trip'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <FlatList
          data={filteredHistory}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderTripItem}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 24 }]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backButton: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: COLORS.backgroundLight,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.text,
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.backgroundLight,
    alignItems: 'center',
  },
  filterTabActive: {
    backgroundColor: COLORS.primary,
  },
  filterTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterTabTextActive: {
    color: COLORS.background,
  },
  listContent: {
    padding: 16,
  },
  tripCard: {
    backgroundColor: COLORS.background,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    borderWidth: 1,
    borderColor: '#EFEFEF',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    flex: 1,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 11,
    fontWeight: 'bold',
  },
  typeBadge: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.primary,
  },
  liteBadge: {
    backgroundColor: '#FFEBEE',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liteBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.danger,
  },
  cancelledByText: {
    fontSize: 12,
    color: COLORS.danger,
    marginTop: 6,
    fontWeight: '500',
  },
  fareText: {
    fontSize: 17,
    fontWeight: 'bold',
    color: COLORS.primary,
    marginLeft: 8,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F1F1',
    marginVertical: 12,
  },
  locationRow: {
    flexDirection: 'row',
    gap: 14,
  },
  dotLine: {
    alignItems: 'center',
    width: 12,
    paddingTop: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  line: {
    width: 1.5,
    flex: 1,
    backgroundColor: COLORS.border,
    marginVertical: 4,
  },
  addressContainer: {
    flex: 1,
  },
  addressLabel: {
    fontSize: 10,
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  addressText: {
    fontSize: 13,
    color: COLORS.text,
    fontWeight: '500',
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    backgroundColor: '#F8F9FA',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metricText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  peopleSection: {
    gap: 12,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  personIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.backgroundLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  personInfo: {
    flex: 1,
  },
  personRole: {
    fontSize: 10,
    fontWeight: 'bold',
    color: COLORS.textSecondary,
    letterSpacing: 0.5,
  },
  personName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: COLORS.text,
    marginTop: 1,
  },
  personSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  vehicleText: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: '500',
    marginTop: 2,
  },
  timestampsSection: {
    gap: 4,
  },
  timestampRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timestampLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  timestampValue: {
    fontSize: 11,
    color: COLORS.text,
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 15,
    color: COLORS.textSecondary,
    marginTop: 16,
    marginBottom: 24,
    textAlign: 'center',
  },
  bookNowButton: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  bookNowText: {
    color: COLORS.background,
    fontWeight: 'bold',
    fontSize: 15,
  },
});
