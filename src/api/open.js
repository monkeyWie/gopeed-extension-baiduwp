import { deepFileList } from '../util.js';

const API_URL = 'https://pan.baidu.com/rest/2.0';
class Client {
  constructor(clientId, clientSecret, refreshToken) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.refreshToken = refreshToken;
    this.headers = {
      'User-Agent': 'netdisk',
    };
  }

  // 调用百度接口，并自动处理access_token过期问题
  async _doRequest(path, params) {
    // 重试3次
    let result = null;
    let lastError = null;
    for (let i = 0; i < 3; i++) {
      params.access_token = await this._refreshAccessToken(this.refreshToken);

      const paramsStr = Object.keys(params)
        .map((key) => `${key}=${params[key]}`)
        .join('&');
      const res = await fetch(`${API_URL}${path}?${paramsStr}`, {
        headers: this.headers,
      });
      // Keep Baidu 64-bit IDs intact before JavaScript number conversion.
      const data = JSON.parse((await res.text()).replace(/("fs_id"\s*:\s*)(\d+)/g, '$1"$2"'));
      if (data.errno != 0) {
        lastError = new Error('接口调用失败，path=' + path + ', errno=' + data.errno);
        // access_token 过期处理，移除缓存
        if ([111, -6].includes(data.errno)) {
          gopeed.storage.remove(this.refreshToken);
          continue;
        }
        throw lastError;
      }
      lastError = null;
      result = data;
      break;
    }
    if (lastError) {
      throw lastError;
    }
    return result;
  }

  async getFileList(dir) {
    const list = await deepFileList(this._doGetList.bind(this), dir, 2);
    return list;
  }

  async selectedFiles(dir, selected) {
    // Resolve names only against the current directory, never across the drive.
    const rows = await this._doGetList(dir);
    const byId = new Map(rows.map(row => [String(row.fs_id), row]));
    const byName = new Map();
    for (const row of rows) {
      byName.set(row.server_filename, byName.has(row.server_filename) ? null : row);
    }
    const chosen = new Map();
    for (const { id, name } of selected) {
      const row = /^\d+$/.test(id || '') ? byId.get(id) : byName.get(name);
      if (!row) throw new MessageError('无法在当前目录确认选中的文件，请检查网盘账号并刷新页面');
      chosen.set(String(row.fs_id), row);
    }
    const files = [];
    const visited = new Set();
    const walk = async (items) => {
      for (const item of items) {
        const id = String(item.fs_id);
        if (visited.has(id)) continue;
        visited.add(id);
        if (item.isdir == 1) await walk(await this._doGetList(item.path));
        else files.push(item);
      }
    };
    await walk(chosen.values());
    return files;
  }

  async _doGetList(dir) {
    var start = 0;
    var limit = 200;
    var params = {
      method: 'list',
      dir,
      web: 'web',
      order: 'name',
    };

    const fileList = [];
    // eslint-disable-next-line no-constant-condition
    while (true) {
      params.start = start;
      params.limit = limit;
      start += limit;

      const data = await this._doRequest('/xpan/file', params);
      if (data.list.length == 0) {
        break;
      }
      fileList.push(
        ...data.list.map((e) => {
          e.path = encodeURIComponent(e.path);
          return e;
        })
      );
      if (data.list.length < limit) break;
    }
    return fileList;
  }

  async _refreshAccessToken(refreshToken) {
    var accessToken = gopeed.storage.get(refreshToken);
    if (!accessToken) {
      const resp = await fetch(
        `https://openapi.baidu.com/oauth/2.0/token?grant_type=refresh_token&refresh_token=${refreshToken}&client_id=${this.clientId}&client_secret=${this.clientSecret}`
      );
      const data = await resp.json();
      accessToken = data.access_token;
      gopeed.storage.set(refreshToken, accessToken);
    }
    return accessToken;
  }

  async getDlink(fid) {
    const params = {
      method: 'filemetas',
      fsids: `[${fid}]`,
      dlink: 1,
    };
    const data = await this._doRequest('/xpan/multimedia', params);
    return `${data.list[0].dlink}&access_token=${await this._refreshAccessToken(this.refreshToken)}`;
  }
}

export default Client;
