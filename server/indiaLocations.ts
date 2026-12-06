export interface IndiaDistrictNode {
  district: string;
  villagesAndTowns: Array<{ name: string; pin: string; lat: number; lng: number }>;
}

export interface IndiaStateNode {
  state: string;
  districts: IndiaDistrictNode[];
}

export const INDIA_LOCATIONS: IndiaStateNode[] = [
  {
    state: 'Maharashtra',
    districts: [
      {
        district: 'Pune',
        villagesAndTowns: [
          { name: 'Pune City', pin: '411001', lat: 18.5204, lng: 73.8567 },
          { name: 'Baramati', pin: '413102', lat: 18.1517, lng: 74.5772 },
          { name: 'Indapur', pin: '413106', lat: 18.1135, lng: 75.0252 },
          { name: 'Shirur', pin: '412210', lat: 18.8266, lng: 74.3746 },
          { name: 'Junnar', pin: '410502', lat: 19.2089, lng: 73.8744 }
        ]
      },
      {
        district: 'Nashik',
        villagesAndTowns: [
          { name: 'Nashik City', pin: '422001', lat: 19.9975, lng: 73.7898 },
          { name: 'Niphad', pin: '422303', lat: 20.0752, lng: 74.1086 },
          { name: 'Sinnar', pin: '422103', lat: 19.845, lng: 73.9987 }
        ]
      },
      {
        district: 'Nagpur',
        villagesAndTowns: [
          { name: 'Nagpur City', pin: '440001', lat: 21.1458, lng: 79.0882 },
          { name: 'Kamptee', pin: '441002', lat: 21.2244, lng: 79.1932 }
        ]
      }
    ]
  },
  {
    state: 'Uttar Pradesh',
    districts: [
      {
        district: 'Chandauli',
        villagesAndTowns: [
          { name: 'Chandauli Sadar', pin: '232104', lat: 25.2602, lng: 83.2683 },
          { name: 'Pt. DDU Nagar (Mughalsarai)', pin: '232101', lat: 25.2838, lng: 83.1156 },
          { name: 'Sakaldiha', pin: '232109', lat: 25.3494, lng: 83.2712 },
          { name: 'Chakia', pin: '232103', lat: 25.0545, lng: 83.2202 },
          { name: 'Naugarh', pin: '232111', lat: 24.8325, lng: 83.2491 },
          { name: 'Saiyadraja', pin: '232110', lat: 25.2496, lng: 83.3774 }
        ]
      },
      {
        district: 'Lucknow',
        villagesAndTowns: [
          { name: 'Lucknow City', pin: '226001', lat: 26.8467, lng: 80.9462 },
          { name: 'Malihabad', pin: '226102', lat: 26.9195, lng: 80.7135 },
          { name: 'Mohanlalganj', pin: '226301', lat: 26.6788, lng: 80.9854 }
        ]
      },
      {
        district: 'Varanasi',
        villagesAndTowns: [
          { name: 'Varanasi City', pin: '221001', lat: 25.3176, lng: 82.9739 },
          { name: 'Pindra', pin: '221206', lat: 25.4685, lng: 82.8421 }
        ]
      },
      {
        district: 'Meerut',
        villagesAndTowns: [
          { name: 'Meerut City', pin: '250001', lat: 28.9845, lng: 77.7064 },
          { name: 'Sardhana', pin: '250342', lat: 29.1462, lng: 77.6152 }
        ]
      }
    ]
  },
  {
    state: 'Gujarat',
    districts: [
      {
        district: 'Anand',
        villagesAndTowns: [
          { name: 'Anand Town', pin: '388001', lat: 22.5645, lng: 72.9289 },
          { name: 'Karamsad', pin: '388325', lat: 22.5484, lng: 72.9054 },
          { name: 'Borsad', pin: '388540', lat: 22.4092, lng: 72.8981 }
        ]
      },
      {
        district: 'Ahmedabad',
        villagesAndTowns: [
          { name: 'Ahmedabad City', pin: '380001', lat: 23.0225, lng: 72.5714 },
          { name: 'Sanand', pin: '382110', lat: 22.9903, lng: 72.3812 }
        ]
      }
    ]
  },
  {
    state: 'Madhya Pradesh',
    districts: [
      {
        district: 'Indore',
        villagesAndTowns: [
          { name: 'Indore City', pin: '452001', lat: 22.7196, lng: 75.8577 },
          { name: 'Sanwer', pin: '453551', lat: 22.9718, lng: 75.8286 },
          { name: 'Mhow', pin: '453441', lat: 22.5525, lng: 75.7565 }
        ]
      },
      {
        district: 'Bhopal',
        villagesAndTowns: [
          { name: 'Bhopal City', pin: '462001', lat: 23.2599, lng: 77.4126 },
          { name: 'Berasia', pin: '463106', lat: 23.6336, lng: 77.4342 }
        ]
      }
    ]
  },
  {
    state: 'Haryana',
    districts: [
      {
        district: 'Karnal',
        villagesAndTowns: [
          { name: 'Karnal City', pin: '132001', lat: 29.6857, lng: 76.9905 },
          { name: 'Nilokheri', pin: '132117', lat: 29.8342, lng: 76.9255 },
          { name: 'Gharaunda', pin: '132114', lat: 29.5398, lng: 76.9708 }
        ]
      },
      {
        district: 'Gurugram',
        villagesAndTowns: [
          { name: 'Gurugram City', pin: '122001', lat: 28.4595, lng: 77.0266 },
          { name: 'Sohna', pin: '122103', lat: 28.2481, lng: 77.0642 }
        ]
      }
    ]
  },
  {
    state: 'Punjab',
    districts: [
      {
        district: 'Ludhiana',
        villagesAndTowns: [
          { name: 'Ludhiana City', pin: '141001', lat: 30.901, lng: 75.8573 },
          { name: 'Khanna', pin: '141401', lat: 30.7071, lng: 76.2167 },
          { name: 'Jagraon', pin: '142026', lat: 30.7881, lng: 75.4737 }
        ]
      }
    ]
  },
  {
    state: 'Tamil Nadu',
    districts: [
      {
        district: 'Madurai',
        villagesAndTowns: [
          { name: 'Madurai City', pin: '625001', lat: 9.9252, lng: 78.1198 },
          { name: 'Melur', pin: '625106', lat: 10.0321, lng: 78.3389 },
          { name: 'Usilampatti', pin: '625532', lat: 9.9652, lng: 77.7885 }
        ]
      },
      {
        district: 'Chennai',
        villagesAndTowns: [
          { name: 'Chennai City', pin: '600001', lat: 13.0827, lng: 80.2707 }
        ]
      }
    ]
  },
  {
    state: 'Rajasthan',
    districts: [
      {
        district: 'Jaipur',
        villagesAndTowns: [
          { name: 'Jaipur City', pin: '302001', lat: 26.9124, lng: 75.7873 },
          { name: 'Chomu', pin: '303702', lat: 27.1631, lng: 75.7219 },
          { name: 'Bassi', pin: '303301', lat: 26.8371, lng: 76.0487 }
        ]
      }
    ]
  },
  {
    state: 'Bihar',
    districts: [
      {
        district: 'Patna',
        villagesAndTowns: [
          { name: 'Patna City', pin: '800001', lat: 25.5941, lng: 85.1376 },
          { name: 'Bihta', pin: '801103', lat: 25.5579, lng: 84.8726 }
        ]
      }
    ]
  },
  {
    state: 'Karnataka',
    districts: [
      {
        district: 'Bengaluru Urban',
        villagesAndTowns: [
          { name: 'Bengaluru City', pin: '560001', lat: 12.9716, lng: 77.5946 }
        ]
      },
      {
        district: 'Mandya',
        villagesAndTowns: [
          { name: 'Mandya Town', pin: '571401', lat: 12.5218, lng: 76.8951 },
          { name: 'Maddur', pin: '571428', lat: 12.5841, lng: 77.0438 }
        ]
      }
    ]
  },
  {
    state: 'West Bengal',
    districts: [
      {
        district: 'Purba Bardhaman',
        villagesAndTowns: [
          { name: 'Bardhaman Town', pin: '713101', lat: 23.2324, lng: 87.8615 },
          { name: 'Kalna', pin: '713409', lat: 23.2194, lng: 88.3661 }
        ]
      },
      {
        district: 'Kolkata',
        villagesAndTowns: [
          { name: 'Kolkata City', pin: '700001', lat: 22.5726, lng: 88.3639 }
        ]
      }
    ]
  },
  {
    state: 'Kerala',
    districts: [
      {
        district: 'Palakkad',
        villagesAndTowns: [
          { name: 'Palakkad Town', pin: '678001', lat: 10.7867, lng: 76.6548 },
          { name: 'Alathur', pin: '678541', lat: 10.6401, lng: 76.5446 }
        ]
      }
    ]
  },
  {
    state: 'Telangana',
    districts: [
      {
        district: 'Hyderabad',
        villagesAndTowns: [
          { name: 'Hyderabad City', pin: '500001', lat: 17.385, lng: 78.4867 }
        ]
      },
      {
        district: 'Warangal',
        villagesAndTowns: [
          { name: 'Warangal Town', pin: '506002', lat: 17.9689, lng: 79.5941 }
        ]
      }
    ]
  },
  {
    state: 'Odisha',
    districts: [
      {
        district: 'Cuttack',
        villagesAndTowns: [
          { name: 'Cuttack City', pin: '753001', lat: 20.4625, lng: 85.883 }
        ]
      }
    ]
  },
  {
    state: 'Assam',
    districts: [
      {
        district: 'Kamrup Metropolitan',
        villagesAndTowns: [
          { name: 'Guwahati', pin: '781001', lat: 26.1445, lng: 91.7362 }
        ]
      }
    ]
  },
  {
    state: 'Delhi',
    districts: [
      {
        district: 'New Delhi',
        villagesAndTowns: [
          { name: 'Connaught Place', pin: '110001', lat: 28.6315, lng: 77.2167 },
          { name: 'Najafgarh', pin: '110043', lat: 28.6092, lng: 76.9798 }
        ]
      }
    ]
  }
];
