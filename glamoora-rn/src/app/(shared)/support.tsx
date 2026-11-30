import React from 'react';
import { ScrollView, View } from 'react-native';
import { SupportPanel } from '../../components/support';
import { TopBar } from '../../components/topbar';
import { C } from '../../theme';

/** Shared customer-service screen (replaces the old messages inbox). */
export default function SupportScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Customer service" sub="We reply from info@astramartechlab.com" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <SupportPanel />
      </ScrollView>
    </View>
  );
}
