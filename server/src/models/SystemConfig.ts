import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';

// 系统配置接口
interface SystemConfigAttributes {
  id: number;
  configKey: string;
  configValue: string;
  configType: 'string' | 'number' | 'boolean' | 'json';
  description?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

type SystemConfigCreationAttributes = Optional<
  SystemConfigAttributes,
  'id' | 'description' | 'createdAt' | 'updatedAt'
>;

export type SystemConfigParsedValue =
  | string
  | number
  | boolean
  | Record<string, unknown>
  | unknown[]
  | null;

class SystemConfig
  extends Model<SystemConfigAttributes, SystemConfigCreationAttributes>
  implements SystemConfigAttributes
{
  public id!: number;
  public configKey!: string;
  public configValue!: string;
  public configType!: 'string' | 'number' | 'boolean' | 'json';
  public description?: string;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  // 获取解析后的值
  public getParsedValue(): SystemConfigParsedValue {
    switch (this.configType) {
      case 'number':
        return Number(this.configValue);
      case 'boolean':
        return this.configValue === 'true';
      case 'json':
        try {
          return JSON.parse(this.configValue) as SystemConfigParsedValue;
        } catch {
          return null;
        }
      default:
        return this.configValue;
    }
  }
}

SystemConfig.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    configKey: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true,
      comment: '配置键名',
    },
    configValue: {
      type: DataTypes.TEXT,
      allowNull: false,
      comment: '配置值',
    },
    configType: {
      type: DataTypes.ENUM('string', 'number', 'boolean', 'json'),
      allowNull: false,
      defaultValue: 'string',
      comment: '值类型',
    },
    description: {
      type: DataTypes.STRING(500),
      allowNull: true,
      comment: '配置说明',
    },
  },
  {
    sequelize,
    tableName: 'system_configs',
    timestamps: true,
  },
);

export default SystemConfig;
