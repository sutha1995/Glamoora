import { Image } from 'expo-image';
import { View } from 'react-native';
import { PAY_LOGOS } from '../payments/logos';

/** Brand marks for a payment method, sized to sit in a checkout row. */
export function PayLogos({ method, height = 18 }: { method: string; height?: number }) {
  const logos = PAY_LOGOS[method];
  if (!logos) return null;
  const h = method === 'Card' ? 10 : method === 'FPX' ? height - 2 : height;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {logos.map((l) => (
        <Image
          key={l.uri}
          source={{ uri: l.uri }}
          contentFit="contain"
          style={{ height: h, width: Math.round(h * l.ratio) }}
        />
      ))}
    </View>
  );
}
