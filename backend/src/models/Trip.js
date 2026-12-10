const mongoose = require('mongoose');

const tripSchema = new mongoose.Schema({
  passengerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  driverId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  pickupLocation: {
    address: String,
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true }
  },
  dropoffLocation: {
    address: String,
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true }
  },
  driverLocation: {
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    updatedAt: { type: Date, default: null }
  },
  distance: {
    type: Number, // in kilometers
    required: true
  },
  estimatedFare: {
    type: Number,
    required: true
  },
  rideType: {
    type: String,
    enum: ['Standard', 'Ladies-Only'],
    default: 'Standard'
  },
  paymentMethod: {
    type: String,
    enum: ['gcash', 'maya', 'cash', 'card'],
    default: 'cash'
  },
  tripStatus: {
    type: String,
    enum: ['Pending', 'Looking for Driver', 'Accepted', 'Arriving', 'In Progress', 'Completed', 'Cancelled'],
    default: 'Pending'
  },
  bookingMethod: {
    type: String,
    default: 'ONLINE'
  },
  passengerName: {
    type: String,
    default: ''
  },
  passengerPhone: {
    type: String,
    default: ''
  },
  acceptedAt: {
    type: Date,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  },
  cancelledBy: {
    type: String,
    enum: ['passenger', 'driver', 'system', null],
    default: null
  },
  cancelledAt: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Prototype logic: Indexing for faster queries if needed later
tripSchema.index({ passengerId: 1, createdAt: -1 });
tripSchema.index({ driverId: 1, createdAt: -1 });

module.exports = mongoose.model('Trip', tripSchema);
