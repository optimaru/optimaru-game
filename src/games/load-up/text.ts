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
      'A truck is loaded for the morning run, a container for a ship, a pallet for a shop. The goods seldom fill the space exactly: what does not fit waits for the next truck, and the gaps between the boxes travel for nothing. Which boxes go, and where does each of them stand? That is a packing problem. This game is its flat version, one floor seen from above with nothing stacked on it.',
      'The two questions cannot be answered one after the other. Most people begin with the biggest box and push it into the first free corner. On these boards that leaves at least one cell in twenty empty, because the trouble shows only at the end, when every gap is too small for every box that is left. Neat rows from wall to wall do not fill the floor either: a board on which they would is thrown out. A better load is then seldom one box away: usually two, three or four boxes have to come off first. Counting helps. Take the cells of the floor from the cells of all boxes: on a full floor, the boxes left behind make up exactly that number.',
      'optimaru does not push boxes around on the floor. It decides the order in which they are loaded, and a fixed rule puts each one down: into the free corner nearest the cab, turned if it lies better that way. A box that finds no room at its turn stays behind. The search changes the order a little, works out the whole load again, and does that thousands of times. The truck you see at the end is loaded in the order it settled on.',
      "Every board here can be filled to the last cell, because it is made by cutting the floor into boxes and adding others. So when optimaru's truck has no empty cell, nobody can load more, and this page can see that for itself. The engine is not told, and it gives no proof. Its rule cannot make every load that a hand can make, so a truck that it does not fill can be beaten. Real loading adds what this floor leaves out: height, weight, axle loads, goods that nothing may stand on, and which stop is unloaded first. The engine's container loading use case has all of these.",
    ],
    ko: [
      '아침 배송을 나갈 트럭, 배에 오를 컨테이너, 매장으로 갈 팔레트에 짐을 싣습니다. 짐이 공간에 딱 들어맞는 일은 드뭅니다. 들어가지 않는 짐은 다음 차를 기다리고, 상자 사이의 빈틈은 헛되이 실려 갑니다. 어떤 상자를 싣고, 각각 어디에 놓을까요? 이것이 패킹 문제입니다. 이 게임은 그 평면판으로, 위에서 내려다본 바닥 하나에 상자를 쌓지 않고 놓습니다.',
      '두 질문은 하나씩 따로 답할 수 없습니다. 대개는 가장 큰 상자부터 집어 비어 있는 첫 구석에 밀어 넣습니다. 이 사이트의 문제에서 그렇게 하면 바닥의 20분의 1 이상이 빕니다. 남은 틈이 남은 상자 모두에게 너무 작다는 사실이 마지막에야 드러나기 때문입니다. 벽에서 벽까지 가지런히 줄을 맞춰 실어도 바닥은 다 차지 않습니다. 그렇게 채울 수 있는 문제는 만들 때 버립니다. 그때 상자 하나만 바꿔서 나아지는 일은 드뭅니다. 보통은 상자를 두 개에서 네 개까지 먼저 내려야 합니다. 세어 보면 도움이 됩니다. 모든 상자의 칸 수에서 바닥의 칸 수를 빼 보세요. 바닥을 꽉 채웠을 때 남는 상자의 칸 수가 정확히 그만큼입니다.',
      'optimaru는 바닥 위에서 상자를 이리저리 밀지 않습니다. 싣는 순서를 정하면, 정해진 규칙이 상자를 하나씩 내려놓습니다. 운전석에서 가장 가까운 빈 구석에 놓고, 돌리는 편이 나으면 돌립니다. 자기 차례에 자리가 없는 상자는 남습니다. 탐색은 순서를 조금 바꾸고 전체 적재를 다시 계산하는 일을 수천 번 되풀이합니다. 마지막에 보이는 트럭은 그렇게 정한 순서대로 실린 것입니다.',
      '여기 나오는 문제는 모두 마지막 한 칸까지 채울 수 있습니다. 바닥을 상자로 나눈 다음 다른 상자를 더해서 만들기 때문입니다. 그래서 optimaru의 트럭에 빈칸이 없으면 아무도 그보다 많이 실을 수 없고, 이 페이지가 그 사실을 직접 확인할 수 있습니다. 엔진은 이 점을 모르며 증명도 하지 않습니다. 엔진의 규칙으로는 손으로 만들 수 있는 모든 적재를 만들 수 없으므로, 엔진이 다 채우지 못한 트럭은 이길 수 있습니다. 실제 적재에는 이 바닥에 없는 조건이 더해집니다. 높이와 무게, 축 하중, 위에 아무것도 올리면 안 되는 짐, 먼저 내려야 하는 짐이 있습니다. 엔진의 컨테이너 적재 유스케이스는 이 조건을 모두 다룹니다.',
    ],
  },
  next: {
    text: {
      en: 'The same choice without a floor plan: one bag and one weight limit.',
      ko: '바닥 배치 없이 고르기만 하는 문제도 있습니다. 가방 하나와 무게 제한 하나입니다.',
    },
    label: { en: 'Play Carry-On', ko: '배낭 싸기 플레이하기' },
    path: 'carry-on/',
  },
};
