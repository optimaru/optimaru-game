// Load Up's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Drag boxes onto the truck, or tap a box and then a cell. Tap a box again to turn it.',
    ko: '상자를 끌어 트럭에 싣거나, 상자를 누른 다음 놓을 칸을 누르세요. 한 번 더 누르면 상자가 돌아갑니다.',
  },
  polish: {
    en: 'Hatched cells are still empty. Put a box on others to take their place, then fill up again.',
    ko: '빗금 친 칸이 아직 비어 있습니다. 실린 상자 위에 다른 상자를 놓으면 바꿔 실을 수 있습니다.',
  },
  measure: { en: 'Cells loaded', ko: '실은 칸' },
  about: {
    en: [
      'Load the truck in a single layer. Each box you choose changes which boxes will fit next. This is a two-dimensional packing problem.',
      'Count the cells in all the boxes and subtract the floor area. To fill the truck exactly, leave behind boxes that add up to the difference.',
      'optimaru tries different loading orders. It places each box in the available corner nearest the cab, rotating it if that helps. If the box does not fit, it skips it.',
      'The game cuts the floor into rectangles and adds extra boxes. That guarantees a perfect fit, even when the engine leaves gaps.',
    ],
    ko: [
      '트럭 바닥에 상자를 한 층만 쌓을 수 있습니다. 먼저 놓은 상자의 위치에 따라 다음에 실을 수 있는 상자가 달라집니다. 이런 문제를 2차원 패킹 문제라고 합니다.',
      '모든 상자의 칸 수를 더한 뒤 트럭 바닥의 칸 수를 빼 보세요. 남겨 둘 상자의 칸 수를 합쳐서 이 값이 나오면 빈틈없이 실을 가능성이 있습니다.',
      'optimaru는 상자를 싣는 순서를 바꿔 가며 빈칸을 줄입니다. 운전석에서 가장 가까운 빈 모서리에 상자를 놓고 필요하면 돌립니다. 자리가 없으면 다음 상자로 넘어갑니다.',
      '트럭 바닥을 직사각형으로 나눈 뒤 여분의 상자를 섞어 퍼즐을 만듭니다. 그래서 엔진이 빈칸을 남긴 판도 끝까지 채울 수 있습니다.',
    ],
  },
  next: {
    text: {
      en: 'Choose what to pack when only weight matters.',
      ko: '이번에는 무게만 따져 가방에 넣을 물건을 골라 보세요.',
    },
    label: { en: 'Play Carry-On', ko: '배낭 싸기 플레이하기' },
    path: 'carry-on/',
  },
};
