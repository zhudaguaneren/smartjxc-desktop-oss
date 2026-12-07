import { DataTypes, Model, Optional } from 'sequelize';
import sequelize from '../config/database';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export interface UserAttributes {
  id: number;
  username: string;
  password: string;
  realName?: string;
  role: 'admin' | 'manager' | 'staff';
  status: number;
  createdAt?: Date;
  updatedAt?: Date;
  permissions?: string | null; // JSON string of permission keys
  authEpoch: string;
}

type UserCreationAttributes = Optional<UserAttributes, 'id' | 'status' | 'authEpoch'>;

class User extends Model<UserAttributes, UserCreationAttributes> implements UserAttributes {
  public id!: number;
  public username!: string;
  public password!: string;
  public realName?: string;
  public role!: 'admin' | 'manager' | 'staff';
  public status!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;
  public permissions?: string | null;
  public authEpoch!: string;

  // 验证密码
  public async validatePassword(password: string): Promise<boolean> {
    return bcrypt.compare(password, this.password);
  }
}

User.init(
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    username: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
    },
    password: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    realName: {
      type: DataTypes.STRING(50),
      allowNull: true,
      field: 'real_name',
    },
    role: {
      type: DataTypes.ENUM('admin', 'manager', 'staff'),
      defaultValue: 'staff',
    },
    status: {
      type: DataTypes.TINYINT,
      defaultValue: 1,
    },
    permissions: {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: null,
      comment: 'JSON string of custom permissions',
    },
    authEpoch: {
      type: DataTypes.UUID,
      allowNull: false,
      defaultValue: DataTypes.UUIDV4,
      field: 'auth_epoch',
    },
  },
  {
    sequelize,
    tableName: 'users',
    hooks: {
      beforeCreate: async (user: User) => {
        if (user.password) {
          user.password = await bcrypt.hash(user.password, 10);
        }
      },
      beforeUpdate: async (user: User) => {
        if (user.changed('password')) {
          user.password = await bcrypt.hash(user.password, 10);
          user.authEpoch = crypto.randomUUID();
        }
      },
    },
  },
);

export default User;
