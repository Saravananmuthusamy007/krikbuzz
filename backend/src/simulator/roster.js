export const TEAM_ROSTERS = {
  'Mumbai Mavericks': {
    short: 'MUM',
    batters: [
      'Aarav Sharma',
      'Rohan Kulkarni',
      'Ishaan Mehta',
      'Surya Deshmukh',
      'Kabir Nair',
      'Devansh Rao',
      'Arjun Verma',
      'Siddharth Joshi',
      'Nikhil Kapoor',
      'Harshil Patel',
      'Yashwant Yadav',
    ],
    bowlers: [
      'Jaspreet Bumrah',
      'Pranav Chahar',
      'Tejas Reddy',
      'Kunal Tiwari',
      'Varun Menon',
    ],
  },
  'Bengaluru Strikers': {
    short: 'BLR',
    batters: [
      'Vihaan Kohli',
      'Aditya Hegde',
      'Karthik Shetty',
      'Reyansh Bhat',
      'Dhruv Gowda',
      'Manav Sinha',
      'Raghav Iyer',
      'Tushar Jain',
      'Anirudh Rao',
      'Samarth Das',
      'Omkar Kulkarni',
    ],
    bowlers: [
      'Mohit Siraj',
      'Akash Deep',
      'Sandeep Kulkarni',
      'Ritesh Chahal',
      'Gaurav Pillai',
    ],
  },
};

export const FALLBACK_HOME_BATTERS = TEAM_ROSTERS['Mumbai Mavericks'].batters;
export const FALLBACK_AWAY_BOWLERS = TEAM_ROSTERS['Bengaluru Strikers'].bowlers;

export function getRosterForTeam(teamName, side = 'home') {
  if (TEAM_ROSTERS[teamName]) return TEAM_ROSTERS[teamName];
  return side === 'home'
    ? TEAM_ROSTERS['Mumbai Mavericks']
    : TEAM_ROSTERS['Bengaluru Strikers'];
}
