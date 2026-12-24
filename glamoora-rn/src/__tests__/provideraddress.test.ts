/**
 * Public provider address privacy: customers see district/Taman + state only,
 * never unit, building, street or postcode details.
 */
import { publicProviderLocation } from '../provideraddress';
import { assert, assertEq, describe } from './harness';

const { it } = describe('Public provider location');

export async function providerAddressTests(): Promise<void> {
  it('hides unit, building, postcode and street from a full studio address', () => {
    const shown = publicProviderLocation('C-05-08, Green Suria Apartment, 43200 Seri Kembangan, Selangor');
    assertEq(shown, 'Seri Kembangan, Selangor', 'district and state remain');
    assert(!/C-05-08|Green Suria|43200/i.test(shown), 'private address parts are not exposed');
  });

  it('keeps a Taman/area but drops the street and postcode', () => {
    const shown = publicProviderLocation('23 Jalan SS 22/11, Damansara Jaya, 47400 Petaling Jaya, Selangor');
    assertEq(shown, 'Damansara Jaya, Selangor', 'street removed');
    assert(!/Jalan|23|47400/i.test(shown), 'street number, street name and postcode are not exposed');
  });

  it('normalises common state abbreviations', () => {
    assertEq(publicProviderLocation('Bukit Bintang, KL'), 'Bukit Bintang, Kuala Lumpur', 'KL is expanded');
  });

  it('never falls back to the raw address when nothing public is available', () => {
    const shown = publicProviderLocation('Level 3, Menara Test, Jalan Test 1, 50450 Kuala Lumpur');
    assert(!/Level|Menara|Jalan|50450/i.test(shown), 'no private parts leak through fallback');
  });
}
