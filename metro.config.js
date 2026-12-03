const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Yönetim paneli (admin/) ayrı bir web paketidir: kendi react kopyası Metro'nun modül çözümünü karıştırmasın.
const blocked = [/\/admin\/.*/, /\/hosting\/admin\/.*/];
const current = config.resolver.blockList;
config.resolver.blockList = current ? [...(Array.isArray(current) ? current : [current]), ...blocked] : blocked;

module.exports = config;
