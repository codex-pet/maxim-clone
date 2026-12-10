const express = require('express');
const router = express.Router();
const Trip = require('../models/Trip');
const User = require('../models/User');

/**
 * PROTOTYPE LOGIC: Get latest pending trip for simulation
 * FIX: Now filters out Ladies-Only rides if the requesting driver is male.
 */
router.get('/latest-pending', async (req, res) => {
  try {
    const { driverGender } = req.query; // Expecting the frontend to pass ?driverGender=male/female

    // Base query: Looking for a driver
    let query = { tripStatus: 'Looking for Driver', driverId: null };

    // FIX: If the driver is NOT female, hide 'Ladies-Only' rides from them
    if (!driverGender || driverGender.toLowerCase() !== 'female') {
      // $ne means "Not Equal" -> Only show rides that are NOT Ladies-Only
      query.rideType = { $ne: 'Ladies-Only' };
    }

    const trip = await Trip.findOne(query)
      .populate('passengerId', 'name gender phoneNumber profilePhoto email')
      .sort({ createdAt: -1 });

    res.json({ success: true, trip });
  } catch (error) {
    console.error('Error fetching pending trip:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch trip' });
  }
});

/**
 * GET DRIVER SUMMARY: Stats and recent trips
 */
router.get('/driver-summary/:driverId', async (req, res) => {
  try {
    const { driverId } = req.params;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Get completed trips for today
    const tripsToday = await Trip.find({
      driverId,
      tripStatus: 'Completed',
      createdAt: { $gte: today }
    });

    const earningsToday = tripsToday.reduce((sum, trip) => sum + (trip.estimatedFare || 0), 0);

    // Get last 5 completed or cancelled trips
    const recentTrips = await Trip.find({
      driverId,
      tripStatus: { $in: ['Completed', 'Cancelled'] }
    })
      .populate('passengerId', 'name')
      .sort({ createdAt: -1 })
      .limit(5);

    res.json({
      success: true,
      stats: {
        tripsCount: tripsToday.length,
        earningsToday: earningsToday,
        rating: 4.8 // Prototype hardcoded rating
      },
      recentTrips: recentTrips.map(t => ({
        id: t._id,
        passenger: t.passengerName || t.passengerId?.name || 'SMS User',
        rideType: t.rideType,
        status: t.tripStatus,
        bookingMethod: t.bookingMethod || 'ONLINE',
        from: t.pickupLocation?.address || 'Unknown',
        fromCoords: {
          latitude: t.pickupLocation?.latitude,
          longitude: t.pickupLocation?.longitude
        },
        to: t.dropoffLocation?.address || 'Unknown',
        fare: `₱ ${t.estimatedFare}`,
        date: new Date(t.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (new Date(t.createdAt).toDateString() === new Date().toDateString() ? ', Today' : `, ${new Date(t.createdAt).toLocaleDateString()}`)
      }))
    });
  } catch (error) {
    console.error('Driver summary error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch driver summary' });
  }
});

const formatHistoryRecord = (t) => {
  const passengerObj = t.passengerId && typeof t.passengerId === 'object' ? t.passengerId : null;
  const driverObj = t.driverId && typeof t.driverId === 'object' ? t.driverId : null;

  const passenger = {
    id: passengerObj?._id ? String(passengerObj._id) : (t.passengerId ? String(t.passengerId) : null),
    name: passengerObj?.name || t.passengerName || 'Passenger',
    phone: passengerObj?.phoneNumber || t.passengerPhone || 'Not provided',
    email: passengerObj?.email || ''
  };

  const driver = driverObj
    ? {
        id: String(driverObj._id),
        name: driverObj.name || 'Driver',
        phone: driverObj.phoneNumber || 'Not provided',
        email: driverObj.email || '',
        vehicleInfo: driverObj.vehicleInfo || null
      }
    : null;

  const createdAtIso = t.createdAt ? new Date(t.createdAt).toISOString() : null;
  const acceptedAtIso = t.acceptedAt ? new Date(t.acceptedAt).toISOString() : null;
  const completedAtIso = t.completedAt ? new Date(t.completedAt).toISOString() : null;
  const cancelledAtIso = t.cancelledAt ? new Date(t.cancelledAt).toISOString() : null;

  return {
    id: String(t._id),
    status: t.tripStatus,
    cancelledBy: t.cancelledBy || null,
    rideType: t.rideType || 'Standard',
    bookingMethod: t.bookingMethod || 'ONLINE',
    from: t.pickupLocation?.address || 'Unknown',
    to: t.dropoffLocation?.address || 'Unknown',
    distance: typeof t.distance === 'number' ? t.distance : Number(t.distance) || 0,
    estimatedFare: t.estimatedFare || 0,
    fare: `₱ ${t.estimatedFare || 0}`,
    paymentMethod: t.paymentMethod || 'cash',
    passenger,
    driver,
    driverName: driver?.name || 'No driver assigned',
    vehicleInfo: driver?.vehicleInfo || null,
    createdAt: createdAtIso,
    acceptedAt: acceptedAtIso,
    completedAt: completedAtIso,
    cancelledAt: cancelledAtIso,
    date: createdAtIso
      ? `${new Date(createdAtIso).toLocaleDateString()} ${new Date(createdAtIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : ''
  };
};

const sortByLatestEvent = (records) =>
  records.sort((a, b) => {
    const timeA = new Date(a.completedAt || a.cancelledAt || a.createdAt || 0).getTime();
    const timeB = new Date(b.completedAt || b.cancelledAt || b.createdAt || 0).getTime();
    return timeB - timeA;
  });

/**
 * GET PASSENGER HISTORY: Completed and cancelled trips for a passenger
 */
router.get('/passenger-history/:passengerId', async (req, res) => {
  try {
    const { passengerId } = req.params;

    const trips = await Trip.find({
      passengerId,
      tripStatus: { $in: ['Completed', 'Cancelled'] }
    })
      .populate('passengerId', 'name phoneNumber email gender')
      .populate('driverId', 'name phoneNumber email gender vehicleInfo')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      history: sortByLatestEvent(trips.map(formatHistoryRecord))
    });
  } catch (error) {
    console.error('Passenger history error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch trip history' });
  }
});

/**
 * GET DRIVER HISTORY: Completed and cancelled trips for a driver
 */
router.get('/driver-history/:driverId', async (req, res) => {
  try {
    const { driverId } = req.params;

    const trips = await Trip.find({
      driverId,
      tripStatus: { $in: ['Completed', 'Cancelled'] }
    })
      .populate('passengerId', 'name phoneNumber email gender')
      .populate('driverId', 'name phoneNumber email gender vehicleInfo')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      history: sortByLatestEvent(trips.map(formatHistoryRecord))
    });
  } catch (error) {
    console.error('Driver history error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch driver trip history' });
  }
});

/**
 * PROTOTYPE LOGIC: Create a new trip
 */
router.post('/', async (req, res) => {
  try {
    const {
      passengerId,
      pickupLocation,
      dropoffLocation,
      distance,
      estimatedFare,
      rideType
    } = req.body;

    const newTrip = new Trip({
      passengerId,
      pickupLocation,
      dropoffLocation,
      distance,
      estimatedFare,
      rideType,
      tripStatus: 'Pending' // Or 'Looking for Driver' depending on your flow
    });

    const savedTrip = await newTrip.save();
    res.status(201).json({ success: true, trip: savedTrip });
  } catch (error) {
    console.error('Error creating trip:', error);
    res.status(500).json({ success: false, message: 'Failed to create trip request' });
  }
});

/**
 * PROTOTYPE LOGIC: Ladies-Only Driver Matching
 */
router.get('/available-drivers', async (req, res) => {
  try {
    const { rideType, passengerGender } = req.query;

    let query = { role: 'DRIVER' };

    if (rideType === 'Ladies-Only') {
      if (passengerGender !== 'female') {
        return res.status(403).json({
          success: false,
          message: 'Ladies-Only mode is only available for female passengers.'
        });
      }
      query.gender = 'female';
    }

    const drivers = await User.find(query).select('name gender liveLocation');
    res.json({ success: true, drivers });
  } catch (error) {
    console.error('Error fetching drivers:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch available drivers' });
  }
});

// ==========================================
// 🚨 GET SINGLE TRIP (For Polling)
// ==========================================
router.get('/:id', async (req, res) => {
  try {
    // Populate driver and passenger info
    const trip = await Trip.findById(req.params.id)
      .populate('driverId', 'name gender phoneNumber profilePhoto vehicleInfo liveLocation')
      .populate('passengerId', 'name gender phoneNumber profilePhoto email');

    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    res.json({ success: true, trip });
  } catch (error) {
    console.error('Error fetching single trip:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch trip' });
  }
});

const emitTripEvent = (req, eventName, payload) => {
  const io = req.app.get('io');
  if (!io) return;
  io.emit(eventName, payload);
  if (payload?.tripId) {
    io.to(`trip:${payload.tripId}`).emit(eventName, payload);
  }
};

/**
 * Update trip details (Prototype)
 */
router.put('/:id', async (req, res) => {
  try {
    const { paymentMethod, status, cancelledBy } = req.body;
    const updateData = {};
    if (paymentMethod) updateData.paymentMethod = paymentMethod;

    // Updates tripStatus based on the frontend request
    if (status) updateData.tripStatus = status;
    if (status === 'Completed') {
      updateData.completedAt = new Date();
    }
    if (status === 'Cancelled') {
      updateData.cancelledBy = cancelledBy || 'passenger';
      updateData.cancelledAt = new Date();
    }

    const updatedTrip = await Trip.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).populate('passengerId', 'name gender')
      .populate('driverId', 'name gender vehicleInfo');

    if (!updatedTrip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    if (updatedTrip.tripStatus === 'Cancelled') {
      const payload = {
        tripId: String(updatedTrip._id),
        trip: updatedTrip,
        status: 'Cancelled',
        cancelledBy: updatedTrip.cancelledBy || 'passenger'
      };
      emitTripEvent(req, 'tripCancelled', payload);
      emitTripEvent(req, 'tripStatusUpdated', payload);
    } else if (status) {
      emitTripEvent(req, 'tripStatusUpdated', {
        tripId: String(updatedTrip._id),
        trip: updatedTrip,
        status: updatedTrip.tripStatus
      });
    }

    res.json({ success: true, trip: updatedTrip });
  } catch (error) {
    console.error('Error updating trip:', error);
    res.status(500).json({ success: false, message: 'Failed to update trip' });
  }
});

/**
 * Cancel a trip (Passenger or Driver)
 * Immediately updates DB status to Cancelled and broadcasts real-time cancellation event.
 */
router.patch('/:id/cancel', async (req, res) => {
  try {
    const cancelledBy = req.body?.cancelledBy || 'passenger';
    const existingTrip = await Trip.findById(req.params.id);

    if (!existingTrip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    if (existingTrip.tripStatus === 'Completed') {
      return res.status(400).json({ success: false, message: 'Cannot cancel a completed trip.' });
    }

    if (existingTrip.tripStatus === 'Cancelled') {
      return res.json({ success: true, trip: existingTrip });
    }

    const updatedTrip = await Trip.findByIdAndUpdate(
      req.params.id,
      {
        tripStatus: 'Cancelled',
        cancelledBy,
        cancelledAt: new Date()
      },
      { new: true }
    ).populate('passengerId', 'name gender')
      .populate('driverId', 'name gender vehicleInfo');

    const payload = {
      tripId: String(updatedTrip._id),
      trip: updatedTrip,
      status: 'Cancelled',
      cancelledBy
    };
    emitTripEvent(req, 'tripCancelled', payload);
    emitTripEvent(req, 'tripStatusUpdated', payload);

    res.json({ success: true, trip: updatedTrip });
  } catch (error) {
    console.error('Error cancelling trip:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel trip' });
  }
});

/**
 * Driver accepts a trip (Prototype)
 * FIX: Atomic check so cancelled or already-taken trips cannot be accepted.
 */
router.patch('/:id/accept', async (req, res) => {
  try {
    const { driverId } = req.body;

    const trip = await Trip.findById(req.params.id);
    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    if (trip.tripStatus === 'Cancelled') {
      return res.status(409).json({
        success: false,
        cancelled: true,
        message: 'This booking has been cancelled by the passenger.'
      });
    }

    if (trip.tripStatus !== 'Looking for Driver') {
      return res.status(400).json({ success: false, message: 'Trip already taken by another driver.' });
    }

    // FIX: Verify driver gender if this is a Ladies-Only ride
    if (trip.rideType === 'Ladies-Only') {
      const driver = await User.findById(driverId);
      if (!driver || driver.gender?.toLowerCase() !== 'female') {
        return res.status(403).json({
          success: false,
          message: 'Access Denied: Only female drivers can accept Ladies-Only rides.'
        });
      }
    }

    const updatedTrip = await Trip.findOneAndUpdate(
      { _id: req.params.id, tripStatus: 'Looking for Driver', driverId: null },
      {
        driverId,
        tripStatus: 'Accepted',
        acceptedAt: new Date()
      },
      { new: true }
    ).populate('passengerId', 'name phoneNumber email gender')
      .populate('driverId', 'name phoneNumber email gender vehicleInfo');

    if (!updatedTrip) {
      const latestTrip = await Trip.findById(req.params.id);
      if (latestTrip?.tripStatus === 'Cancelled') {
        return res.status(409).json({
          success: false,
          cancelled: true,
          message: 'This booking has been cancelled by the passenger.'
        });
      }
      return res.status(400).json({ success: false, message: 'Trip already taken by another driver.' });
    }

    emitTripEvent(req, 'tripStatusUpdated', {
      tripId: String(updatedTrip._id),
      trip: updatedTrip,
      status: 'Accepted'
    });

    res.json({ success: true, trip: updatedTrip });
  } catch (error) {
    console.error('Error accepting trip:', error);
    res.status(500).json({ success: false, message: 'Failed to accept trip' });
  }
});

/**
 * Update Trip Status (Prototype)
 * Transitions: Accepted -> Arriving -> In Progress -> Completed
 */
router.patch('/:id/status', async (req, res) => {
  try {
    const { status, cancelledBy } = req.body;
    const existingTrip = await Trip.findById(req.params.id);
    if (!existingTrip) return res.status(404).json({ success: false, message: 'Trip not found' });

    if (existingTrip.tripStatus === 'Cancelled' && status !== 'Cancelled') {
      return res.status(409).json({
        success: false,
        cancelled: true,
        message: 'This booking has been cancelled by the passenger.'
      });
    }

    const updateData = { tripStatus: status };
    if (status === 'Completed') {
      updateData.completedAt = new Date();
    }
    if (status === 'Cancelled') {
      updateData.cancelledBy = cancelledBy || 'passenger';
      updateData.cancelledAt = new Date();
    }

    const trip = await Trip.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).populate('passengerId', 'name phoneNumber email gender')
      .populate('driverId', 'name phoneNumber email gender vehicleInfo');

    if (!trip) return res.status(404).json({ success: false, message: 'Trip not found' });

    // Ensure driver stays Online and ready for new bookings after completing a trip
    if (trip.tripStatus === 'Completed' && trip.driverId) {
      const driverIdToUpdate = trip.driverId._id || trip.driverId;
      await User.findByIdAndUpdate(driverIdToUpdate, { status: 'Online' });
    }

    const payload = {
      tripId: String(trip._id),
      trip,
      status: trip.tripStatus,
      cancelledBy: trip.cancelledBy
    };
    if (trip.tripStatus === 'Cancelled') {
      emitTripEvent(req, 'tripCancelled', payload);
    }
    emitTripEvent(req, 'tripStatusUpdated', payload);

    res.json({ success: true, trip });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update trip status' });
  }
});

/**
 * Update Driver's Live Location for an Active Trip
 */
router.patch('/:id/driver-location', async (req, res) => {
  try {
    const { latitude, longitude, driverId } = req.body;
    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
    }

    const updatedAt = new Date();
    const trip = await Trip.findByIdAndUpdate(
      req.params.id,
      {
        driverLocation: {
          latitude: lat,
          longitude: lng,
          updatedAt
        }
      },
      { new: true }
    );

    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    const effectiveDriverId = driverId || trip.driverId;
    if (effectiveDriverId) {
      User.findByIdAndUpdate(effectiveDriverId, {
        liveLocation: { type: 'Point', coordinates: [lng, lat] }
      }).catch(() => {});
    }

    emitTripEvent(req, 'driverLocationUpdated', {
      tripId: String(trip._id),
      driverId: effectiveDriverId ? String(effectiveDriverId) : null,
      latitude: lat,
      longitude: lng,
      updatedAt: updatedAt.toISOString()
    });

    res.json({
      success: true,
      driverLocation: { latitude: lat, longitude: lng, updatedAt }
    });
  } catch (error) {
    console.error('Error updating driver location:', error);
    res.status(500).json({ success: false, message: 'Failed to update driver location' });
  }
});

/**
 * Update Driver Status (Prototype)
 */
router.patch('/driver-status/:id', async (req, res) => {
  try {
    const { status } = req.body; // Offline, Online, Busy
    await User.findByIdAndUpdate(req.params.id, { status });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update status' });
  }
});

module.exports = router;