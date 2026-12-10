import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../constants/colors';
import useNetworkStatus from '../hooks/useNetworkStatus';

import HomeScreen from '../screens/passenger/HomeScreen';
import BookScreen from '../screens/passenger/BookScreen';
import LiteScreen from '../screens/passenger/LiteScreen';
import VoiceScreen from '../screens/passenger/VoiceScreen';

const Tab = createBottomTabNavigator();

export default function MainTabs() {
  const navigation = useNavigation();
  const { isConnected, isLowSignal, isPoorConnection } = useNetworkStatus();
  const currentTabRef = useRef('Home');
  const promptedRef = useRef(false);

  useEffect(() => {
    if (!isPoorConnection) {
      promptedRef.current = false;
      return;
    }

    // Do not interrupt if already on Lite Mode or already prompted for this outage
    if (promptedRef.current || currentTabRef.current === 'Lite') {
      return;
    }

    promptedRef.current = true;

    const title = !isConnected ? 'No Internet Connection' : 'Weak Signal Detected';
    const message = !isConnected
      ? 'You appear to be offline. Would you like to switch to Lite Mode to book a ride via SMS?'
      : 'Your network connection is slow or unstable. Would you like to switch to Lite Mode for reliable SMS booking?';

    Alert.alert(title, message, [
      { text: 'Stay Here', style: 'cancel' },
      {
        text: 'Use Lite Mode',
        onPress: () => navigation.navigate('MainTabs', { screen: 'Lite' }),
      },
    ]);
  }, [isConnected, isLowSignal, isPoorConnection, navigation]);

  return (
    <Tab.Navigator
      screenListeners={{
        state: (e) => {
          const tabState = e.data?.state;
          if (tabState && typeof tabState.index === 'number') {
            currentTabRef.current = tabState.routes[tabState.index]?.name || 'Home';
          }
        },
      }}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.tabInactive,
        tabBarStyle: {
          backgroundColor: COLORS.cardBackground,
          borderTopWidth: 1,
          borderTopColor: COLORS.border,
          paddingTop: 7,
          paddingBottom: 6,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.06,
          shadowRadius: 10,
          elevation: 10,
        },
        tabBarIcon: ({ color, size }) => {
          let iconName;
          if (route.name === 'Home') iconName = 'home-outline';
          else if (route.name === 'Book') iconName = 'car-outline';
          else if (route.name === 'Lite') iconName = 'flash-outline';
          else if (route.name === 'Voice') iconName = 'mic-outline';
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Book" component={BookScreen} />
      <Tab.Screen name="Lite" component={LiteScreen} />
      <Tab.Screen name="Voice" component={VoiceScreen} />
    </Tab.Navigator>
  );
}