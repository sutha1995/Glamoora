import { Redirect } from 'expo-router';
import React from 'react';
import { useApp } from '../store';

export default function Index() {
  const { ready, user, oauthOnboardingPending } = useApp();
  if (!ready) return null;
  if (oauthOnboardingPending) return <Redirect href="/onboarding" />;
  const home = user ? (user.role === 'provider' ? '/dashboard' : user.role === 'admin' ? '/admin' : '/home') : '/auth';
  return <Redirect href={home} />;
}
