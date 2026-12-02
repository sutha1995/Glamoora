/**
 * Malaysian administrative geography for the address form.
 *
 * 13 states + the 3 federal territories, each with its capital coordinates
 * (used to anchor addresses that fall outside the service-area list) and a
 * practical city list. Not exhaustive gazetteer data — enough coverage that a
 * customer anywhere in Malaysia can name where they are.
 */
export interface MalaysianState {
  name: string;
  /** Capital / anchor coordinates (approximate). */
  lat: number;
  lng: number;
  cities: string[];
}

export const MALAYSIAN_STATES: MalaysianState[] = [
  {
    name: 'Johor', lat: 1.4927, lng: 103.7414,
    cities: ['Johor Bahru', 'Iskandar Puteri', 'Pasir Gudang', 'Skudai', 'Kulai', 'Muar', 'Batu Pahat', 'Kluang', 'Segamat', 'Kota Tinggi', 'Mersing', 'Tangkak', 'Yong Peng', 'Pontian', 'Simpang Renggam', 'Chaah'],
  },
  {
    name: 'Kedah', lat: 6.1252, lng: 100.3682,
    cities: ['Alor Setar', 'Sungai Petani', 'Kulim', 'Langkawi', 'Jitra', 'Kuala Ketil', 'Pokok Sena', 'Bedong', 'Padang Serai', 'Baling', 'Yan', 'Sik', 'Bukit Kayu Hitam', 'Changlun', 'Kuah'],
  },
  {
    name: 'Kelantan', lat: 6.1248, lng: 102.2384,
    cities: ['Kota Bharu', 'Pasir Mas', 'Tanah Merah', 'Machang', 'Pasir Puteh', 'Kuala Krai', 'Gua Musang', 'Jeli', 'Wakaf Bharu', 'Tumpat', 'Bachok', 'Ketereh', 'Pengkalan Chepa', 'Rantau Panjang', 'Kuala Balah', 'Dabong'],
  },
  {
    name: 'Melaka', lat: 2.1896, lng: 102.2501,
    cities: ['Malacca City', 'Ayer Keroh', 'Alor Gajah', 'Jasin', 'Masjid Tanah', 'Batu Berendam', 'Klebang', 'Merlimau', 'Sungai Rambai', 'Durian Tunggal', 'Lubok China', 'Bemban', 'Telok Mas', 'Tangga Batu'],
  },
  {
    name: 'Negeri Sembilan', lat: 2.7297, lng: 101.9381,
    cities: ['Seremban', 'Nilai', 'Port Dickson', 'Bahau', 'Kuala Pilah', 'Tampin', 'Rembau', 'Gemas', 'Jempol', 'Senawang', 'Seri Sendayan', 'Mantin', 'Rasah', 'Lukut'],
  },
  {
    name: 'Pahang', lat: 3.8122, lng: 103.3295,
    cities: ['Kuantan', 'Temerloh', 'Mentakab', 'Cameron Highlands', 'Bentong', 'Raub', 'Jerantut', 'Maran', 'Pekan', 'Muadzam Shah', 'Kuala Lipis', 'Rompin', 'Bera', 'Gambang', 'Beserah'],
  },
  {
    name: 'Perak', lat: 4.5975, lng: 101.0901,
    cities: ['Ipoh', 'Taiping', 'Teluk Intan', 'Seri Iskandar', 'Sitiawan', 'Kuala Kangsar', 'Batu Gajah', 'Parit Buntar', 'Kampar', 'Tapah', 'Tanjung Malim', 'Bagan Datuk', 'Sungkai', 'Slim River', 'Lenggong', 'Gerik', 'Ayer Tawar', 'Pengkalan Hulu'],
  },
  {
    name: 'Perlis', lat: 6.4410, lng: 100.1970,
    cities: ['Kangar', 'Arau', 'Padang Besar', 'Kaki Bukit', 'Wang Kelian', 'Beseri', 'Simpang Ampat', 'Abi'],
  },
  {
    name: 'Pulau Pinang', lat: 5.4141, lng: 100.3288,
    cities: ['George Town', 'Butterworth', 'Bukit Mertajam', 'Seberang Jaya', 'Bayan Lepas', 'Perai', 'Nibong Tebal', 'Kepala Batas', 'Balik Pulau', 'Batu Ferringhi', 'Tanjung Bungah', 'Jelutong', 'Air Itam', 'Simpang Ampat', 'Sungai Bakap', 'Batu Kawan'],
  },
  {
    name: 'Sabah', lat: 5.9788, lng: 116.0753,
    cities: ['Kota Kinabalu', 'Sandakan', 'Tawau', 'Lahad Datu', 'Keningau', 'Semporna', 'Kudat', 'Ranau', 'Kundasang', 'Beaufort', 'Putatan', 'Papar', 'Penampang', 'Tuaran', 'Sipitang', 'Tenom', 'Kota Belud', 'Kota Marudu', 'Beluran', 'Pitas'],
  },
  {
    name: 'Sarawak', lat: 1.5533, lng: 110.3592,
    cities: ['Kuching', 'Miri', 'Sibu', 'Bintulu', 'Sarikei', 'Mukah', 'Kapit', 'Limbang', 'Lawas', 'Sri Aman', 'Betong', 'Samarahan', 'Serian', 'Bau', 'Lundu', 'Marudi', 'Kanowit', 'Song', 'Dalat', 'Belaga', 'Asajaya'],
  },
  {
    name: 'Selangor', lat: 3.0850, lng: 101.5320,
    cities: ['Shah Alam', 'Petaling Jaya', 'Subang Jaya', 'Klang', 'Kajang', 'Rawang', 'Puchong', 'Seri Kembangan', 'Cyberjaya', 'Sepang', 'Banting', 'Semenyih', 'Kuala Selangor', 'Kuala Kubu Bharu', 'Sungai Buloh', 'Jenjarom', 'Kapar', 'Port Klang', 'Sabak Bernam', 'Bestari Jaya', 'Batang Kali'],
  },
  {
    name: 'Terengganu', lat: 5.3290, lng: 103.1350,
    cities: ['Kuala Terengganu', 'Chukai', 'Dungun', 'Marang', 'Jerteh', 'Kertih', 'Kuala Berang', 'Besut', 'Setiu', 'Paka', 'Merchang', 'Rantau Abang'],
  },
  {
    name: 'Kuala Lumpur', lat: 3.1390, lng: 101.6869,
    cities: ['KL City Centre', 'Bukit Bintang', 'Bangsar', 'Mont Kiara', 'Cheras', 'Kepong', 'Sentul', 'Wangsa Maju', 'Setapak', 'Ampang Hilir', 'Bandar Tun Razak', 'Segambut', 'Lembah Pantai', 'Titiwangsa', 'Damansara Town Centre'],
  },
  {
    name: 'Putrajaya', lat: 2.9264, lng: 101.6964,
    cities: ['Presint 1', 'Presint 2', 'Presint 3', 'Presint 4', 'Presint 5', 'Presint 6', 'Presint 7', 'Presint 8', 'Presint 9', 'Presint 10', 'Presint 11', 'Presint 12', 'Presint 14', 'Presint 15', 'Presint 16', 'Presint 18'],
  },
  {
    name: 'Labuan', lat: 5.2831, lng: 115.2300,
    cities: ['Victoria', 'Rancha-Rancha', 'Layang-Layangan', 'Bukit Kalam', 'Patau-Patau', 'Sungai Lada', 'Gersik', 'Kiansam'],
  },
];
