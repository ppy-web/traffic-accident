"""Split combination lamps, trunk garnish, lower valance and reflectors."""
from math import cos, pi, sin
from .body import cap, rail, deck, plan, SHELF, END
from .mesh import BLACK, DARK, LOW, V, grid, line, n, path, sample
from .fascia import Fascia

# The trunk lid cut runs through both lenses.
CUT = [(632, 733), (655, 805), (670, 857), (686, 915)]
INNER = [(732, 425, 626), (738, 410, 628), (750, 408, 632), (784, 423, 642),
         (828, 451, 658), (858, 478, 666), (878, 511, 671), (891, 552, 674), (914, 679, 681)]
OUTER = [(732, 638, 1048), (759, 646, 1037), (781, 653, 1039),
         (807, 661, 1057), (846, 673, 1101), (899, 687, 1162),
         (917, 691, 1178), (929, 743, 1182), (939, 793, 1180),
         (948, 852, 1175), (954, 921, 1169), (958, 1016, 1161), (960, 1118, 1154)]


def inner_lamp(p):
    p.band("Ruby", INNER, 9, "9D0512", across=True, wall=12, edge=3, cuts=n(7, 3))
    p.band("Ruby", [(425, 752, 760), (464, 747, 825), (505, 747, 858),
                    (549, 749, 880), (628, 751, 892), (666, 869, 896)], 12, "61000B")
    p.brightwork([(427, 761, 439, 755), (463, 828, 474, 817),
                  (476, 845, 489, 832), (511, 869, 520, 850),
                  (561, 885, 568, 863), (669, 901, 665, 884)], 15,
                 material="Ruby", shades=["600009", "DB1D26", "AE0511", "F82D30", "700009"])
    p.band("Ruby", [(476, 775, 788), (498, 759, 810), (545, 759, 830),
                    (589, 766, 788), (638, 769, 775)], 16, "B5030C")
    for i in range(n(4, 2)):
        z = 743+7*i
        p.seam([(u, z+(u-435)*.012) for u in sample(435, 626, n(7, 3))], 20,
               1.8, "EE2930" if i%2 else "90000B", "Ruby", 3)
    # Only the inboard clear prism is energised in reverse.
    p.band("Reverse", [(545, 799, 804), (572, 796, 827), (608, 795, 841),
                       (633, 795, 846), (648, 839, 848)], 20)
    if not LOW:
        for j in range(7):
            u = 561+j*11
            p.seam([(u, 798), (u+9, min(807+8*j, 844))], 22, 1.6, "72787C", "Optics", 3)
        for j in range(4):
            p.seam([(472+j*11, 791+j*12), (515+j*8, 810+j*9), (557+j*9, 819+j*8)],
                   19, 2, "D8131B", "Ruby", 3)
    p.band("Lens", INNER, 25, across=True, wall=15, cuts=n(7, 3))


def outer_lamp(p):
    p.band("Ruby", OUTER, 10, "BB0912", across=True, edge=2.8, wall=14, cuts=n(11, 5))
    p.band("Ruby", [(650, 739, 744), (694, 740, 906), (817, 744, 921),
                    (973, 746, 936), (1020, 762, 939), (1041, 814, 940),
                    (1152, 926, 946)], 13, "80020B")
    # A silver spear continues the clear turn reflector around the corner.
    p.brightwork([(698, 861, 698, 851), (811, 874, 811, 857),
                  (953, 890, 953, 868), (1035, 895, 1035, 881),
                  (1128, 914, 1130, 909)], 19, steps=n(3, 1))
    p.prisms([(683, 801, 855, 23), (738, 799, 860, 14), (801, 800, 865, 6),
              (867, 802, 870, 4), (897, 805, 873, 2), (922, 821, 876, -3),
              (952, 861, 879, -8)], 21, 818)
    p.brightwork([(674, 795, 680, 803), (783, 792, 783, 799),
                  (889, 794, 889, 802), (919, 808, 918, 820),
                  (952, 853, 951, 868)], 23, steps=n(2, 1))
    # Bent red running light over and around the clear bowl. Separate
    # lower stop lens and high stop lamp share the game's braking channel.
    p.band("LED_Red", [(671, 765, 771), (686, 762, 825), (698, 800, 860),
                       (715, 845, 874), (727, 861, 879), (812, 873, 890),
                       (949, 891, 907), (982, 895, 903)], 26, cuts=2)
    p.band("Stop_lamp", [(684, 750, 757), (699, 749, 786), (805, 747, 789),
                         (891, 746, 789), (921, 751, 781), (928, 767, 775)], 20, cuts=2)
    p.band("Ruby", [(927, 748, 765), (962, 745, 830), (983, 746, 855),
                    (1024, 744, 820), (1033, 749, 776)], 19, "BD0611")
    if not LOW:
        for j in range(4):
            z = 751+j*10
            p.seam([(u, z+2*cos(u*.03)) for u in sample(697, 922, 12)], 22,
                   1.25, "EA1B20", "Ruby", 3)
        for j in range(10):
            u = 936+j*9
            p.seam([(u, 751), (u+7, 794)], 22, 2, "F02728", "Ruby", 3)
        p.brightwork([(704, 904, 705, 915), (786, 919, 786, 929), (865, 933, 865, 941),
                      (961, 943, 961, 950), (1100, 949, 1100, 954), (1154, 948, 1154, 953)],
                     15, material="Ruby", steps=3, relief=4,
                     shades=["72000B", "FA2425", "DA1115", "F83D3E", "9F0413"])
        for z in (771, 782, 794, 806, 818):
            p.seam([(u, z+1.6*sin(u*.11)) for u in sample(962, 1016, 7)],
                   22, 1.4, "E31819", "Ruby", 3)
        p.seam([(1016, 818), (1094, 877), (1156, 930)], 17, 2, "DD2024", "Ruby")
    p.band("Lens", OUTER, 31, across=True, wall=23, cuts=n(14, 6))
    p.seam(path(CUT, n(3, 1)), 28, 4)


def trunk(p):
    # Trapezoidal licence-plate brow, deep drawn recess and rolled lid hem.
    p.band("Moulding", [(0, 834, 893), (386, 838, 894), (419, 841, 895), (471, 892, 896)],
           10, BLACK, wall=15)
    p.brightwork([(0, 841, 0, 892), (135, 842, 136, 893), (269, 843, 272, 894),
                  (372, 844, 386, 895), (406, 844, 435, 896), (419, 845, 466, 895)], 15,
                 shades=["222831", "68737F", "B3BDC6", "F5F6F8", "515A62"], relief=12, steps=n(4, 2))
    # Narrow specular return along the inclined sides of the recess.
    well = [(0, 598), (194, 599), (248, 601), (276, 607), (292, 617),
            (307, 635), (335, 689), (405, 831)]
    if not LOW:
        p.seam(path(well, 3), 3, 2.3, "C3C3C0", "Chrome")
    hem = [(0, 509), (260, 511), (411, 514), (461, 520), (492, 531), (518, 551),
           (542, 579), (572, 625), (609, 688), (632, 733)]
    p.seam(path(hem, n(3, 1)), 5, 2.9, "323236")
    p.seam(path([(686, 915), (703, 977), (712, rail(True, 712))], n(5, 2)), 4, 2.55, DARK)
    pts = [cap(p.side, True, 712, t)+V((0, 0, 2)) for t in sample(0, 1, n(18, 8))]
    f = plan(True, 712)[0]/869
    pts += [deck(p.side, y, f+(.862-f)*(END-y)/(END-SHELF))+V((0, 0, 1.7))
            for y in sample(END, SHELF, n(8, 3))[1:]]
    line("Moulding", pts, 2.45, DARK, steps=n(4, 3))


def valance(p):
    # A stepped black insert rolls under the bumper. The side reflectors are
    # passive parts, so they stay dark when the driver applies the brakes.
    p.band("Moulding", [(0, 148, 303), (418, 151, 303), (482, 154, 300),
                        (510, 157, 288), (544, 163, 262), (628, 180, 186)], 7, BLACK, wall=11)
    p.brightwork([(0, 220, 0, 296), (179, 218, 179, 296), (330, 216, 330, 296),
                  (441, 212, 441, 295), (494, 209, 496, 289), (530, 207, 533, 263),
                  (583, 203, 583, 208)], 11, material="Moulding",
                 shades=["090A0C", "33363C", "191C20", "202226", "111216"], relief=9, steps=n(3, 1))
    p.band("Moulding", [(636, 376, 388), (687, 317, 393), (709, 311, 395),
                        (812, 321, 403), (876, 331, 404), (903, 337, 394), (918, 348, 360)],
           10, "101419", wall=13, edge=2.7)
    p.band("Ruby", [(685, 353, 358), (704, 330, 365), (723, 328, 367),
                    (864, 342, 378), (882, 347, 374), (888, 349, 359)], 17, "BA050D", wall=6)
    p.seam([(666, 376), (783, 384), (897, 389)], 14, 4, "373B40")
    if not LOW:
        for j in range(3):
            p.seam([(710, 339+9*j), (792, 347+9*j), (876, 353+9*j)], 19,
                   1.5, "E81719", "Ruby", 3)
    if p.side > 0:
        rings = [[V((443+r*cos(a), y, 142+r*sin(a))) for a in sample(0, 2*pi, n(18, 9))[:-1]]
                 for r, y in [(28, 4310), (28, 4500), (25, 4501), (24, 4410)]]
        grid("Moulding", rings[:2], None, "404146", True)
        grid("Chrome", rings[1:3], (0, 1, 0), "8F9296", True)
        grid("Moulding", rings[2:], None, BLACK, True)


def build(s):
    p = Fascia(s, True)
    inner_lamp(p)
    outer_lamp(p)
    trunk(p)
    valance(p)
