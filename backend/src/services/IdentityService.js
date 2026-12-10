const admin = require('firebase-admin');
const User = require('../models/User');

class IdentityService {
  static async verifyAndSyncUser(idToken, role, name, gender) {
    try {
      // 1. Verify token with Firebase
      const decodedToken = await admin.auth().verifyIdToken(idToken);
      const { uid, phone_number } = decodedToken;

      if (!phone_number) {
        throw new Error("Phone number not found in token.");
      }

      // 2. Check if user exists in MongoDB
      let user = await User.findOne({ firebaseUid: uid });

      if (!user) {
        // Create new user if they don't exist
        user = new User({
          firebaseUid: uid,
          phoneNumber: phone_number,
          name: name || '',
          role: role || 'PASSENGER',
          gender: gender || 'unspecified'
        });
        await user.save();
        console.log(`✨ New User Registered: ${phone_number} (${name || 'No Name'})`);
      } else {
        // Update name if provided and not already set
        if (name && !user.name) {
          user.name = name;
          await user.save();
        }
        console.log(`🔑 User Logged In: ${phone_number}`);
      }

      return user;
    } catch (error) {
      console.error("IdentityService Error:", error.message);
      throw error;
    }
  }

  static async syncEmailUser(email, role, name, gender) {
    try {
      let user = await User.findOne({ email });

      if (!user) {
        user = new User({
          email,
          name: name || '',
          role: role || 'PASSENGER',
          gender: gender || 'unspecified',
          firebaseUid: `email-${Date.now()}-${Math.floor(Math.random() * 1000)}`
        });
        await user.save();
        console.log(`✨ New Email User Registered: ${email} (${name || 'No Name'})`);
      } else {
        let needsSave = false;
        if (name && !user.name) {
          user.name = name;
          needsSave = true;
        }
        if (!user.firebaseUid) {
          user.firebaseUid = `email-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          needsSave = true;
        }
        if (needsSave) await user.save();
        console.log(`🔑 Email User Logged In: ${email}`);
      }
      return user;
    } catch (error) {
      console.error("IdentityService Email Sync Error:", error.message);
      throw error;
    }
  }

  static getPhoneVariants(phoneNumber) {
    if (!phoneNumber) return [];
    const cleaned = String(phoneNumber).replace(/[\s-]/g, '');
    const variants = new Set([cleaned]);
    if (cleaned.startsWith('+63') && cleaned.length === 13) {
      variants.add(`0${cleaned.slice(3)}`);
      variants.add(cleaned.slice(3));
    } else if (cleaned.startsWith('09') && cleaned.length === 11) {
      variants.add(`+63${cleaned.slice(1)}`);
      variants.add(cleaned.slice(1));
    } else if (cleaned.startsWith('9') && cleaned.length === 10) {
      variants.add(`+63${cleaned}`);
      variants.add(`0${cleaned}`);
    }
    return Array.from(variants);
  }

  static async syncMockPhoneUser(phoneNumber, role, name, gender) {
    try {
      const variants = this.getPhoneVariants(phoneNumber);
      let user = await User.findOne({ phoneNumber: { $in: variants } });

      if (!user) {
        user = new User({
          phoneNumber,
          name: name || '',
          role: role || 'PASSENGER',
          gender: gender || 'unspecified',
          firebaseUid: `mock-${Date.now()}-${Math.floor(Math.random() * 1000)}`
        });
        await user.save();
        console.log(`✨ New Mock Phone User Registered: ${phoneNumber} (${name || 'No Name'})`);
      } else {
        let needsSave = false;
        if (name && !user.name) {
          user.name = name;
          needsSave = true;
        }
        if (!user.firebaseUid) {
          user.firebaseUid = `mock-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
          needsSave = true;
        }
        if (needsSave) await user.save();
        console.log(`🔑 Mock Phone User Logged In: ${phoneNumber}`);
      }

      return user;
    } catch (error) {
      console.error('IdentityService Mock Phone Sync Error:', error.message);
      throw error;
    }
  }

  static async findUserByEmail(email) {
    return await User.findOne({ email });
  }

  static async findUserByPhone(phoneNumber) {
    const variants = this.getPhoneVariants(phoneNumber);
    return await User.findOne({ phoneNumber: { $in: variants } });
  }
}

module.exports = IdentityService;