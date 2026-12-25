// The names a player can choose from while typing, the same for everybody: g for the grid and tic-tac-toe, c for the career path, w the others in "Who am I".
// Used by the server (/names/base.json) and by tools/build.js, which puts them on the file host (public/app/names.json).
module.exports = ({ PLAYERS, CAREERS, LIST, grid }) => {
  const c = [...new Set([...CAREERS.map(x => x.names[0]), ...PLAYERS.map(p => p.name)])].sort(), has = new Set(c);
  return { g: grid, c, w: [...new Set(LIST.map(x => x.n))].filter(n => !has.has(n)).sort() };
};
