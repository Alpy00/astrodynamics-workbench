export interface MissionCard { key: string; name: string; when: string; story: string; look: string }

export const MISSIONS: MissionCard[] = [
  { key: "apollo-11", name: "Apollo 11", when: "July 1969", story: "Armstrong, Aldrin and Collins fly to the Moon. Two of them walk on it and all three come home eight days later.", look: "The way out is so slow at the end that the Moon has to pull the ship over the hill. Then a six-minute burn behind the Moon catches it." },
  { key: "artemis-1", name: "Artemis I", when: "November to December 2022", story: "Orion flies without a crew. It spends six days in a wide, very steady orbit that circles the Moon backwards.", look: "Two low passes, 130 km over the Moon, do most of the steering. The engine only helps." },
  { key: "artemis-2", name: "Artemis II", when: "April 2026", story: "Four astronauts loop around the Moon, the first people to travel there since 1972.", look: "After one long burn the Moon's pull alone bends the path back to the Earth." },
  { key: "capstone", name: "CAPSTONE", when: "July to November 2022", story: "A probe the size of a microwave oven takes four and a half months to reach the Moon, because that needs far less fuel.", look: "It drifts out to one and a half million kilometres. There the Sun's pull reshapes the path for free." },
  { key: "voyager-2", name: "Voyager 2", when: "1977 to 1989", story: "One spacecraft visits Jupiter, Saturn, Uranus and Neptune, using a line-up of the planets that comes about every 176 years.", look: "Watch the speed. It drops as the probe climbs away from the Sun and jumps at each planet." },
  { key: "voyager-1", name: "Voyager 1", when: "1977 to 1980", story: "It leaves after its twin and overtakes it. Saturn then throws it up and out of the plane of the planets.", look: "At Jupiter its speed around the Sun almost doubles." },
  { key: "perseverance", name: "Perseverance", when: "July 2020 to February 2021", story: "The rover coasts for nearly seven months and lands in Jezero crater on Mars.", look: "It does not aim at Mars. It aims at the place where Mars will be 203 days later." },
];
