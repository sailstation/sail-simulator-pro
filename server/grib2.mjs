// Decodificador GRIB2 mínimo e estrito (ADR-0011) para os subconjuntos que o filtro do NOMADS
// devolve (NOAA GFS 0,25°): edição 2, grade lat/lon regular (modelo 3.0), packing simples
// (modelo 5.0), sem bitmap. Qualquer outro formato é recusado com erro claro — nunca se tenta
// "adivinhar" dados meteorológicos.
//
// Layout conferido byte a byte contra arquivos reais do NCEP (o g2 do NCEP usa inteiros com
// sinal em sign-magnitude e campos de 1 octeto onde se poderia esperar 2):
//   seção 1: data de referência em +12 (ano u16, mês, dia, hora, min, s);
//   seção 3: fonte da grade em +5 (0 = definida por modelo), npts u32 em +6, modelo u16 em +12,
//            Ni u32 em +30, Nj u32 em +34, lat/lon inicial/final sm32 em +46/+50/+55/+59
//            (µgraus), passos u32 em +63/+67, varredura em +71 (linha a linha, +i);
//   seção 4 (modelo 0): categoria +9, número +10, unidade do prazo +17, prazo u32 em +18,
//            tipo de nível +22, escala (1 octeto, sign-magnitude) +23, valor u32 em +24;
//   seção 5 (modelo 0): npts u32 em +5, R float32 IEEE em +11, escalas E/D sm16 em +15/+17,
//            bits por valor em +19;
//   seção 6: modelo em +5 (255 = sem bitmap);
//   seção 7: dados a partir de +5, exatamente ceil(npts × bits / 8) octetos, MSB primeiro.
const latin = (buf, from, to) => buf.toString("latin1", from, to);

const sm16 = (buf, o) => { const v = buf.readUInt16BE(o); return (v & 0x8000 ? -1 : 1) * (v & 0x7fff); };
const sm32 = (buf, o) => { const v = buf.readUInt32BE(o); return (v & 0x80000000 ? -1 : 1) * (v & 0x7fffffff); };

function unpackBits(buf, from, count, bits) {
  const values = new Float64Array(count);
  let bitpos = 0;
  for (let k = 0; k < count; k++) {
    let v = 0;
    for (let t = 0; t < bits; t++) {
      const p = bitpos + t;
      v = v * 2 + ((buf[from + (p >> 3)] >> (7 - (p & 7))) & 1);
    }
    bitpos += bits;
    values[k] = v;
  }
  return values;
}

function unpackMessage(buf, offset) {
  const total = Number(buf.readBigUInt64BE(offset + 8));
  if (offset + total > buf.length) throw new Error("Mensagem GRIB truncada.");
  const message = { discipline: buf[offset + 6] };
  let s = offset + 16;
  let npts = 0, R = 0, E = 0, D = 0, bits = 0;
  while (s + 5 <= offset + total) {
    if (latin(buf, s, s + 4) === "7777") break;
    const len = buf.readUInt32BE(s);
    if (len < 5 || s + len > offset + total) throw new Error("Seção GRIB com tamanho inválido (arquivo truncado?).");
    const sec = buf[s + 4];
    if (sec === 1) {
      message.refTime = Date.UTC(buf.readUInt16BE(s + 12), buf[s + 14] - 1, buf[s + 15], buf[s + 16], buf[s + 17], buf[s + 18]);
    } else if (sec === 3) {
      if (buf[s + 5] !== 0) throw new Error("Grade predefinida (sem modelo 3.0) não suportada.");
      if (buf.readUInt16BE(s + 12) !== 0) throw new Error("Só grade lat/lon regular (modelo 3.0) é suportada.");
      if (buf.readUInt32BE(s + 38) !== 0) throw new Error("Ângulo básico não padronizado não suportado.");
      const ni = buf.readUInt32BE(s + 30), nj = buf.readUInt32BE(s + 34);
      const latFirst = sm32(buf, s + 46) / 1e6, latLast = sm32(buf, s + 55) / 1e6;
      const lonFirst = sm32(buf, s + 50) / 1e6, lonLast = sm32(buf, s + 59) / 1e6;
      const scan = buf[s + 71];
      if (scan & 0x20) throw new Error("Varredura por colunas não suportada.");
      if ((scan & 0x80) !== 0 || (latLast > latFirst) !== Boolean(scan & 0x40)) {
        throw new Error("Varredura incoerente com os limites da grade.");
      }
      message.grid = { ni, nj, latFirst, latLast, lonFirst, lonLast };
    } else if (sec === 4) {
      if (buf.readUInt16BE(s + 7) !== 0) throw new Error("Só o modelo de definição de produto 4.0 é suportado.");
      message.category = buf[s + 9];
      message.number = buf[s + 10];
      const unit = buf[s + 17];
      const perUnit = { 0: 1 / 60, 1: 1, 2: 24 }[unit];
      if (perUnit === undefined) throw new Error(`Unidade de prazo de previsão desconhecida: ${unit}.`);
      message.forecastHours = buf.readUInt32BE(s + 18) * perUnit;
      message.levelType = buf[s + 22];
      // fator de escala do nível: 1 octeto, sign-magnitude (layout do g2 do NCEP)
      const scale = buf[s + 23];
      message.levelValue = buf.readUInt32BE(s + 24) / 10 ** ((scale & 0x80 ? -1 : 1) * (scale & 0x7f));
    } else if (sec === 5) {
      if (buf.readUInt16BE(s + 9) !== 0) throw new Error("Só packing simples (modelo 5.0) é suportado.");
      npts = buf.readUInt32BE(s + 5);
      R = buf.readFloatBE(s + 11);
      E = sm16(buf, s + 15);
      D = sm16(buf, s + 17);
      bits = buf[s + 19];
    } else if (sec === 6) {
      if (buf[s + 5] !== 255) throw new Error("Bitmap não suportado.");
    } else if (sec === 7) {
      if (!message.grid) throw new Error("Seção de dados antes da definição da grade.");
      const expected = Math.ceil(bits * npts / 8);
      if (len - 5 !== expected) throw new Error(`Dados GRIB com tamanho inesperado (${len - 5}, esperado ${expected}).`);
      const packed = unpackBits(buf, s + 5, npts, bits);
      const values = new Float64Array(npts);
      for (let k = 0; k < npts; k++) values[k] = (R + packed[k] * 2 ** E) / 10 ** D;
      message.values = values;
    }
    s += len;
  }
  if (!message.grid || !message.values || message.values.length !== message.grid.ni * message.grid.nj) {
    throw new Error("Mensagem GRIB incompleta ou com grade inconsistente.");
  }
  message.validTime = message.refTime + message.forecastHours * 3600_000;
  return { message, total };
}

// Decodifica todas as mensagens GRIB2 de um buffer (o filtro do NOMADS concatena uma por variável).
export function decodeGrib2(buf) {
  const messages = [];
  let offset = 0;
  while (offset + 16 <= buf.length) {
    if (latin(buf, offset, offset + 4) !== "GRIB") throw new Error("Arquivo não é GRIB (magic ausente).");
    if (buf[offset + 7] !== 2) throw new Error(`Edição GRIB ${buf[offset + 7]} não suportada (só edição 2).`);
    const { message, total } = unpackMessage(buf, offset);
    messages.push(message);
    offset += total;
  }
  if (!messages.length) throw new Error("Nenhuma mensagem GRIB no arquivo.");
  return messages;
}
