// Carry-On's texts for the shell and for the "about this problem" section of its page. The title, the pitch and
// the textbook name are in the catalog; the words on the board are in words.ts. English and Korean are changed
// together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap an item to pack it. Maximize your score without going over the weight limit.',
    ko: '물건을 누르면 가방에 들어갑니다. 무게 제한을 지키면서 점수를 높여 보세요.',
  },
  // The board says more after a move (tellChange in words.ts); this one has to be true of any finished answer.
  polish: {
    en: 'Tap something in the bag to take it out, and put in something worth more.',
    ko: '가방에 든 물건을 눌러 꺼내고, 그 자리에 더 값진 물건을 넣어 보세요.',
  },
  measure: { en: 'Points in the bag', ko: '가방에 담은 점수' },
  // What it says of the boards is what the generator makes sure of (model.ts): taking the most value per kilo first
  // never packs the best bag.
  about: {
    en: [
      'Each item has a weight and a point value. Which combination earns the most points without exceeding the weight limit? This is the knapsack problem.',
      'Start with the most points per kilogram. If nothing else fits, try taking one item out. Two lighter items may fit together and score more.',
      'optimaru starts with the same ranking. It adds, removes and swaps items, occasionally repacking part of the bag. It keeps the highest score it finds.',
      'With 14 items there are 16,384 possible combinations. After the game, a separate calculation checks the highest score you could achieve within the weight limit.',
    ],
    ko: [
      '물건마다 무게와 점수가 다릅니다. 무게 제한을 지키면서 가장 높은 점수를 내려면 무엇을 챙겨야 할까요? 이를 배낭 문제라고 합니다.',
      '먼저 1kg당 점수가 높은 물건부터 담아 보세요. 더 넣을 수 없다면 하나를 빼 보세요. 가벼운 물건 두 개를 대신 넣으면 점수가 더 오를 수 있습니다.',
      'optimaru도 1kg당 점수가 높은 순서로 짐을 쌉니다. 물건을 넣고 빼거나 서로 바꾸고, 가끔은 짐을 일부 꺼내 다시 싸면서 최고점을 기록합니다.',
      '물건이 14개면 조합은 16,384가지입니다. 게임이 끝나면 엔진과 별도로 무게 제한을 지키면서 얻을 수 있는 최고점을 계산합니다.',
    ],
  },
  next: {
    text: {
      en: 'Arrange boxes of different sizes on a truck floor.',
      ko: '크기가 다른 상자들을 트럭 바닥에 맞춰 실어 보세요.',
    },
    label: { en: 'Play Load Up', ko: '짐 싣기 플레이하기' },
    path: 'load-up/',
  },
};
