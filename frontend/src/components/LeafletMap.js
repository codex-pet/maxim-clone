import React, { useRef, useEffect, useState, useMemo } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

const DRIVER_ICON_ASSET = require('../../assets/img/goryde-splash-icon.png');
let cachedDriverIconDataUri = null;

async function loadDriverIconDataUri() {
  if (cachedDriverIconDataUri) return cachedDriverIconDataUri;
  try {
    const asset = Asset.fromModule(DRIVER_ICON_ASSET);
    if (!asset.localUri) {
      await asset.downloadAsync();
    }
    const localUri = asset.localUri || asset.uri;
    if (localUri && localUri.startsWith('file://')) {
      const file = new File(localUri);
      const base64 = await file.base64();
      if (base64) {
        cachedDriverIconDataUri = `data:image/png;base64,${base64}`;
        return cachedDriverIconDataUri;
      }
    }
    cachedDriverIconDataUri = localUri || null;
    return cachedDriverIconDataUri;
  } catch (err) {
    console.warn('Could not load custom driver marker icon:', err?.message || err);
    return null;
  }
}

const LeafletMap = ({
  pickup,
  destination,
  driverLocation,
  onRouteCalculated,
  fullScreen = false,
  style
}) => {
  const webViewRef = useRef(null);
  const isMapLoadedRef = useRef(false);
  const [driverIconUri, setDriverIconUri] = useState(cachedDriverIconDataUri);

  useEffect(() => {
    let active = true;
    if (!driverIconUri) {
      loadDriverIconDataUri().then((uri) => {
        if (active && uri) setDriverIconUri(uri);
      });
    }
    return () => {
      active = false;
    };
  }, [driverIconUri]);

  // Memoize HTML so WebView never reloads when props change
  const mapHtml = useMemo(() => `
    <!DOCTYPE html>
    <html>
    <head>
      <title>GoRyde Map</title>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
      <style>
        html, body { height: 100%; width: 100%; margin: 0; padding: 0; overflow: hidden; }
        #map { height: 100%; width: 100%; }
        .marker-label {
          background: white;
          border: 1px solid #ccc;
          padding: 2px 5px;
          border-radius: 3px;
          font-size: 10px;
          font-weight: bold;
        }
        .driver-marker-wrapper {
          width: 42px;
          height: 42px;
          border-radius: 50%;
          background: #FFFFFF;
          border: 3px solid #10B981;
          box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .driver-marker-wrapper img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
      </style>
    </head>
    <body>
      <div id="map"></div>
      <script>
        var map = L.map('map').setView([8.5884, 123.3404], 13); // Default to Dipolog City
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap'
        }).addTo(map);

        window.addEventListener('resize', function() {
          map.invalidateSize();
        });
        setTimeout(function() { map.invalidateSize(); }, 200);

        var pickupMarker, dropoffMarker, driverMarker, routeLayer;
        var lastRouteKey = null;
        var lastDriverIconUrl = null;

        function buildDriverIcon(iconUrl) {
          if (iconUrl) {
            return L.divIcon({
              className: '',
              html: '<div class="driver-marker-wrapper"><img src="' + iconUrl + '" alt="Driver" /></div>',
              iconSize: [42, 42],
              iconAnchor: [21, 21],
              tooltipAnchor: [0, -22]
            });
          }
          return null;
        }

        window.updateMarkers = function(payload) {
          var parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
          var pickup = parsed.pickup;
          var destination = parsed.destination;
          var driver = parsed.driver;
          var driverIconUrl = parsed.driverIconUrl || null;

          if (pickup && typeof pickup.lat === 'number' && typeof pickup.lng === 'number') {
            if (!pickupMarker) {
              pickupMarker = L.marker([pickup.lat, pickup.lng]).addTo(map)
                .bindTooltip("Pickup", { permanent: true, direction: 'top' });
            } else {
              pickupMarker.setLatLng([pickup.lat, pickup.lng]);
            }
          }

          if (destination && typeof destination.lat === 'number' && typeof destination.lng === 'number') {
            if (!dropoffMarker) {
              dropoffMarker = L.marker([destination.lat, destination.lng]).addTo(map)
                .bindTooltip("Drop-off", { permanent: true, direction: 'top' });
            } else {
              dropoffMarker.setLatLng([destination.lat, destination.lng]);
            }
          }

          if (driver && typeof driver.lat === 'number' && typeof driver.lng === 'number') {
            var customIcon = buildDriverIcon(driverIconUrl);
            if (!driverMarker || (driverIconUrl && driverIconUrl !== lastDriverIconUrl)) {
              if (driverMarker) map.removeLayer(driverMarker);
              lastDriverIconUrl = driverIconUrl;
              if (customIcon) {
                driverMarker = L.marker([driver.lat, driver.lng], {
                  icon: customIcon,
                  zIndexOffset: 1000
                }).addTo(map).bindTooltip("Driver", { permanent: true, direction: 'top' });
              } else {
                driverMarker = L.circleMarker([driver.lat, driver.lng], {
                  color: '#10B981',
                  fillColor: '#38BDF8',
                  fillOpacity: 0.85,
                  radius: 9
                }).addTo(map).bindTooltip("Driver", { permanent: true, direction: 'top' });
              }
            } else {
              driverMarker.setLatLng([driver.lat, driver.lng]);
            }

            // Center map on driver when no pickup/destination route is shown (e.g. Driver Home)
            if (!pickup && !destination) {
              map.setView([driver.lat, driver.lng], Math.max(map.getZoom(), 15));
            }
          }

          // Only recalculate OSRM route when pickup or destination actually changes
          if (
            pickup && destination &&
            typeof pickup.lat === 'number' && typeof pickup.lng === 'number' &&
            typeof destination.lat === 'number' && typeof destination.lng === 'number'
          ) {
            var routeKey = pickup.lat + ',' + pickup.lng + '->' + destination.lat + ',' + destination.lng;
            if (routeKey !== lastRouteKey) {
              lastRouteKey = routeKey;
              var url = 'https://router.project-osrm.org/route/v1/driving/' +
                pickup.lng + ',' + pickup.lat + ';' + destination.lng + ',' + destination.lat +
                '?overview=full&geometries=geojson';

              fetch(url)
                .then(function(res) { return res.json(); })
                .then(function(res) {
                  if (res.routes && res.routes.length > 0) {
                    var route = res.routes[0];
                    if (routeLayer) map.removeLayer(routeLayer);

                    routeLayer = L.geoJSON(route.geometry, {
                      style: { color: '#38BDF8', weight: 5, opacity: 0.8 }
                    }).addTo(map);

                    map.fitBounds(routeLayer.getBounds(), { padding: [50, 50] });

                    window.ReactNativeWebView.postMessage(JSON.stringify({
                      type: 'ROUTE_CALCULATED',
                      distance: route.distance / 1000,
                      duration: route.duration / 60
                    }));
                  }
                })
                .catch(function() {});
            }
          }
        };
      </script>
    </body>
    </html>
  `, []);

  const injectData = () => {
    if (webViewRef.current && isMapLoadedRef.current) {
      try {
        const serialized = JSON.stringify({
          pickup,
          destination,
          driver: driverLocation,
          driverIconUrl: driverIconUri
        });
        webViewRef.current.injectJavaScript(`window.updateMarkers(${serialized}); true;`);
      } catch (err) {
        console.error('Map injection error:', err);
      }
    }
  };

  useEffect(() => {
    injectData();
  }, [pickup, destination, driverLocation, driverIconUri]);

  const onMessage = (event) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'ROUTE_CALCULATED' && onRouteCalculated) {
        onRouteCalculated(data);
      }
    } catch (e) {}
  };

  return (
    <View style={[styles.container, fullScreen && styles.fullScreenContainer, style]}>
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: mapHtml }}
        style={styles.map}
        onMessage={onMessage}
        onLoadEnd={() => {
          isMapLoadedRef.current = true;
          injectData();
        }}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        renderLoading={() => <ActivityIndicator style={styles.loader} size="large" color="#10B981" />}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 350,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  fullScreenContainer: {
    flex: 1,
    height: '100%',
    borderRadius: 0,
    borderWidth: 0,
  },
  map: {
    flex: 1,
  },
  loader: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -20,
    marginTop: -20,
  }
});

export default LeafletMap;
