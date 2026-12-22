const named =
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext';

const literal =
  /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)\([^)]*\)?/iu;

const namedColor = new RegExp(`(?<![\\w-])(?:${named.replaceAll(' ', '|')})(?![\\w-])`, 'iu');

/** Finds a hex value or color function anywhere in a string. */
const literalColor = (text: string): string | undefined => literal.exec(text)?.[0];

/** Finds any color in a CSS value, including names such as `red`. */
export const valueColor = (value: string): string | undefined => {
  const plain = value.replaceAll(/"[^"]*"|'[^']*'|url\([^)]*\)|--[\w-]+/gu, ' ');

  return literalColor(plain) ?? namedColor.exec(plain)?.[0];
};

/** Finds a color in text from code, where `#1234` can also be an issue number. */
export const textColor = (text: string): string | undefined => {
  const color = literalColor(text);
  const short = color?.startsWith('#') === true && color.length < '#123456'.length;
  const before = text.slice(0, text.indexOf('#'));

  const painted =
    /(?:color|background|border|outline|shadow|fill|stroke|\d(?:px|r?em)|solid)[^;]*$/iu;

  const styled = text.trim() === color || painted.test(before);

  return short && !styled ? undefined : color;
};
